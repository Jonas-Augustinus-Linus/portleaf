//go:build gno190

package main

import (
	"errors"

	"github.com/gnolang/gno/tm2/pkg/bft/privval/signer/local"
	"github.com/gnolang/gno/tm2/pkg/crypto/ed25519"
)

// Only used for newly provisioned development chains. Never rotate an
// existing validator or relax the accepted genesis key types.
func provisionValidator(path string) (*local.FileKey, error) {
	return local.GeneratePersistedFileKeyOfType(path, local.KeyTypeEd25519)
}

func openValidator(path string) (*local.FileKey, error) {
	key, err := local.LoadFileKey(path)
	if err != nil {
		return nil, err
	}
	if _, ok := key.PubKey.(ed25519.PubKeyEd25519); !ok {
		return nil, errors.New("expected an Ed25519 validator for a new v1.9.0 development chain")
	}
	return key, nil
}
