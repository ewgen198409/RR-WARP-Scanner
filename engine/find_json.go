package main

import (
	"encoding/json"
	"io"
	"os"
)

// JSON shapes consumed by the LuCI tools page. Kept separate from the scan
// schema on purpose: these are small verdicts, not endpoint lists.
type junkProfile struct {
	JC      int    `json:"jc"`
	JMin    int    `json:"jmin"`
	JMax    int    `json:"jmax"`
	I1      string `json:"i1"`
	Working int    `json:"working"`
	Total   int    `json:"total"`
	Label   string `json:"label,omitempty"`
}

type foundJunk struct {
	Complete bool        `json:"complete"`
	Junk     junkProfile `json:"junk"`
}

type sniProfile struct {
	SNI      string `json:"sni"`
	Working  int    `json:"working"`
	Total    int    `json:"total"`
	Protocol string `json:"protocol"`
}

type foundSNI struct {
	Complete bool       `json:"complete"`
	SNI      sniProfile `json:"sni"`
}

func emitJSON(v any) error {
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	return enc.Encode(v)
}

func emitJSONTo(w io.Writer, v any) error {
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(v)
}
