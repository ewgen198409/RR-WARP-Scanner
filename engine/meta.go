package main

import "encoding/json"

type metaResult struct {
	loc      string
	colo     string
	coloCity string
	coloISO  string
}

func parseMeta(body string) metaResult {
	m, _ := parseMetaOK(body)
	return m
}

// parseMetaOK separates a real /meta answer from an error page that happens
// to be valid JSON but carries no exit information.
func parseMetaOK(body string) (metaResult, bool) {
	var m struct {
		Country string `json:"country"`
		Colo    struct {
			IATA string `json:"iata"`
			City string `json:"city"`
			CCA2 string `json:"cca2"`
		} `json:"colo"`
	}
	if err := json.Unmarshal([]byte(body), &m); err != nil {
		return metaResult{}, false
	}
	out := metaResult{loc: m.Country, colo: m.Colo.IATA, coloCity: m.Colo.City, coloISO: m.Colo.CCA2}
	if out.loc == "" || out.colo == "" {
		return metaResult{}, false
	}
	return out, true
}
