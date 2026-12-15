//go:build !gno190

package main

import "github.com/gnolang/gno/tm2/pkg/bft/privval/signer/local"

// Preserve the validator profile used by existing v1.8.1 installations.
func provisionValidator(path string) (*local.FileKey, error) {
	return local.GeneratePersistedFileKey(path)
}

func openValidator(path string) (*local.FileKey, error) {
	return local.LoadFileKey(path)
}
