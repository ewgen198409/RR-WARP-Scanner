package main

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync"

	tea "github.com/charmbracelet/bubbletea"
)

// Progress file for the LuCI front end, which polls over ubus and cannot
// stream stdout. One line, rewritten atomically (tmp + rename):
//
//	phase1:<scanned>:<total> | phase2:<scanned>:<total> | done
type progressWriter struct {
	path string
	mu   sync.Mutex
}

func newProgressWriter(path string) *progressWriter {
	if path == "" {
		return nil
	}
	p := &progressWriter{path: path}
	p.write("starting")
	return p
}

func (p *progressWriter) set(label string, done, total int) {
	if p == nil {
		return
	}
	p.write(fmt.Sprintf("%s:%d:%d", label, done, total))
}

func (p *progressWriter) done() {
	if p == nil {
		return
	}
	p.write("done")
}

func (p *progressWriter) write(line string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	tmp := p.path + ".tmp"
	if err := os.WriteFile(tmp, []byte(line+"\n"), 0644); err != nil {
		return
	}
	_ = os.Rename(tmp, p.path)
}

// liveWriter appends one JSON line per working tunnel as soon as phase 2
// verifies it, so the LuCI page can show a live feed instead of a bare bar.
type liveWriter struct {
	mu   sync.Mutex
	file *os.File
}

func newLiveWriter(path string) *liveWriter {
	if path == "" {
		return nil
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if err != nil {
		return nil
	}
	return &liveWriter{file: f}
}

func (w *liveWriter) add(r endpointResult) {
	if w == nil {
		return
	}
	line, err := json.Marshal(luciEndpointFrom(r))
	if err != nil {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	_, _ = w.file.Write(append(line, '\n'))
}

func (w *liveWriter) close() {
	if w == nil {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	_ = w.file.Close()
}

// emitProgress mirrors the scan's emit stream into the progress file, so the UI
// gets a live percentage without the backend having to parse stderr.
type progressEmitter struct {
	pw    *progressWriter
	live  *liveWriter
	inner emitter
	total int
	done  int
	label string
	mu    sync.Mutex
}

// newProgressEmitter builds the single emitter shared by every phase of one run.
func newProgressEmitter(pw *progressWriter, live *liveWriter) *progressEmitter {
	if pw == nil && live == nil {
		return nil
	}
	return &progressEmitter{pw: pw, live: live}
}

// finish writes the terminal "done" marker. Called once, when the whole run is
// over - not per phase, because the scan's own end is followed by the speed
// phase and the UI must keep showing progress through it.
func (pe *progressEmitter) finish() {
	if pe == nil {
		return
	}
	pe.mu.Lock()
	defer pe.mu.Unlock()
	pe.pw.done()
}

// phase labels a multi-attempt run (auto-I1): the page shows the label as is,
// so it can say which profile is being tried instead of a bare percentage.
func (pe *progressEmitter) phase(label string, done, total int) {
	if pe == nil {
		return
	}
	pe.mu.Lock()
	defer pe.mu.Unlock()
	pe.label, pe.done, pe.total = label, done, total
	pe.pw.set(label, done, total)
}

func (pe *progressEmitter) emit(msg tea.Msg) {
	if pe.inner != nil {
		pe.inner(msg)
	}
	pe.mu.Lock()
	defer pe.mu.Unlock()
	switch m := msg.(type) {
	case stepMsg:
		// Phase 1 (port discovery) reports as a step; give the UI something to
		// show while it runs, since it has no item count.
		if !m.done && !m.fail {
			pe.label = "phase1"
			pe.done, pe.total = 0, 0
			pe.pw.set(pe.label, pe.done, pe.total)
		}
	case barBeginMsg:
		// barBeginMsg already carries the phase name. Guessing from "a done
		// happened earlier" mislabelled every second auto-I1 pass as a speed
		// test: auto-I1 re-runs both phases for each init-packet profile.
		pe.total = m.total
		pe.done = 0
		switch {
		case strings.HasPrefix(m.label, "Speedtest"):
			pe.label = "speed"
		case strings.HasPrefix(m.label, "Phase 1"):
			pe.label = "phase1"
		default:
			pe.label = "phase2"
		}
		pe.pw.set(pe.label, pe.done, pe.total)
	case foundMsg:
		// Only stable working tunnels go to the live feed; torn and failed ones
		// are filtered out just as they are in the results view.
		if m.result.ok && m.result.durable {
			pe.live.add(m.result)
		}
	case probedMsg:
		pe.done++
		pe.pw.set(pe.label, pe.done, pe.total)
	case doneMsg:
		// A doneMsg ends the current phase; the next barBeginMsg names the
		// following one explicitly, so no state has to be carried here.
		pe.pw.set(pe.label, pe.done, pe.total)
	}
}
