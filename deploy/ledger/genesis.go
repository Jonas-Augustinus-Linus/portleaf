// Offline, one-time conversion for the two private Portleaf dev ledgers.
// Build from the pinned Gno source directory. Reads no wallet or validator keys.
// Only the unsigned gnodev package is re-issued by a one-use local deployer.
// Historical user transactions must still verify under the original chain ID.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"time"

	"github.com/gnolang/gno/gno.land/pkg/gnoland"
	"github.com/gnolang/gno/gno.land/pkg/sdk/vm"
	"github.com/gnolang/gno/tm2/pkg/amino"
	bft "github.com/gnolang/gno/tm2/pkg/bft/types"
	"github.com/gnolang/gno/tm2/pkg/crypto"
	"github.com/gnolang/gno/tm2/pkg/crypto/ed25519"
	"github.com/gnolang/gno/tm2/pkg/sdk/bank"
	"github.com/gnolang/gno/tm2/pkg/std"
)

const lab = "gno.land/r/demo/portleaf"

type source struct {
	Genesis json.RawMessage
	Blocks  []struct {
		Height int64
		Time   time.Time
		Txs    [][]byte
	}
}

func convert(r io.Reader, w io.Writer, validator crypto.PubKey, treasury, realm string) error {
	var in source
	if err := json.NewDecoder(r).Decode(&in); err != nil {
		return err
	}
	var doc bft.GenesisDoc
	if err := amino.UnmarshalJSON(in.Genesis, &doc); err != nil {
		return err
	}
	state, ok := doc.AppState.(gnoland.GnoGenesisState)
	if !ok || doc.ChainID != "dev" || doc.InitialHeight > 1 || state.InitialHeight > 1 ||
		len(state.PastChainIDs) != 0 || len(state.Txs) != 1 || len(state.Txs[0].Tx.Msgs) != 1 ||
		len(state.Balances) != 2 || len(doc.Validators) != 1 || (realm != lab && realm != lab+"/v1" && realm != lab+"/journal") {
		return fmt.Errorf("unexpected source chain")
	}
	msg, ok := state.Txs[0].Tx.Msgs[0].(vm.MsgAddPackage)
	if !ok || msg.Package == nil || msg.Package.Path != realm || msg.Creator.String() != "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5" {
		return fmt.Errorf("unexpected dev package")
	}
	// Preserve account numbers by retaining the genesis ordering.
	signer := ed25519.GenPrivKey()
	for i, bal := range state.Balances {
		switch bal.Address.String() {
		case msg.Creator.String():
			state.Balances[i].Address = signer.PubKey().Address()
		case treasury:
			if bal.Amount.String() != "1000000000000ugnot" {
				return fmt.Errorf("unexpected treasury balance")
			}
		default:
			return fmt.Errorf("unexpected initial account")
		}
	}
	msg.Creator = signer.PubKey().Address()
	state.Txs[0].Tx.Msgs[0] = msg
	if err := gnoland.SignGenesisTxs(state.Txs, signer, doc.ChainID); err != nil {
		return err
	}
	doc.Validators[0].PubKey = validator
	doc.Validators[0].Address = validator.Address()
	for i, b := range in.Blocks {
		if b.Height != int64(i+1) || b.Time.IsZero() || len(b.Txs) > 1 {
			return fmt.Errorf("invalid dev block %d", i+1)
		}
		for _, raw := range b.Txs {
			var tx std.Tx
			if err := amino.Unmarshal(raw, &tx); err != nil {
				return err
			}
			encoded, err := amino.Marshal(tx)
			if err != nil || !bytes.Equal(raw, encoded) || len(tx.Msgs) != 1 || len(tx.Signatures) != 1 {
				return fmt.Errorf("non-canonical dev transaction at %d", b.Height)
			}
			switch m := tx.Msgs[0].(type) {
			case vm.MsgCall:
				if m.PkgPath != realm {
					return fmt.Errorf("foreign realm")
				}
			case bank.MsgSend:
				if m.FromAddress.String() != treasury {
					return fmt.Errorf("unexpected funding source")
				}
			default:
				return fmt.Errorf("unexpected transaction")
			}
			state.Txs = append(state.Txs, gnoland.TxWithMetadata{Tx: tx, Metadata: &gnoland.GnoTxMetadata{
				Timestamp: b.Time.Unix(), BlockHeight: b.Height, ChainID: doc.ChainID,
			}})
		}
	}
	doc.InitialHeight = int64(len(in.Blocks)) + 1
	state.InitialHeight = doc.InitialHeight
	doc.AppState = state
	if err := doc.Validate(); err != nil {
		return err
	}
	buf, err := amino.MarshalJSON(doc)
	if err != nil {
		return err
	}
	_, err = w.Write(buf)
	return err
}
