// Portleaf's single-validator dev node. Do not connect it to a public chain.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"github.com/gnolang/gno/gno.land/pkg/gnoland"
	"github.com/gnolang/gno/tm2/pkg/bft/config"
	"github.com/gnolang/gno/tm2/pkg/bft/node"
	"github.com/gnolang/gno/tm2/pkg/bft/privval/signer/local"
	"github.com/gnolang/gno/tm2/pkg/bft/privval/state"
	bft "github.com/gnolang/gno/tm2/pkg/bft/types"
	"github.com/gnolang/gno/tm2/pkg/events"
	p2p "github.com/gnolang/gno/tm2/pkg/p2p/types"
)

func configure(dir string, port string) (*config.Config, error) {
	p, err := strconv.ParseUint(port, 10, 16)
	if err != nil || p < 1024 {
		return nil, errors.New("bad port")
	}
	cfg := config.DefaultConfig().SetRootDir(dir)
	cfg.Moniker = "portleaf-local"
	cfg.FastSyncMode = false
	cfg.DBBackend = "pebbledb"
	cfg.RPC.ListenAddress = "tcp://" + net.JoinHostPort("127.0.0.1", port)
	cfg.RPC.CORSAllowedOrigins = nil
	cfg.RPC.Unsafe = false
	cfg.P2P.ListenAddress = "tcp://127.0.0.1:0"
	cfg.P2P.PeerExchange = false
	cfg.P2P.MaxNumInboundPeers = 0
	cfg.P2P.MaxNumOutboundPeers = 0
	cfg.Consensus.CreateEmptyBlocks = false
	cfg.Consensus.TimeoutCommit = 100 * time.Millisecond
	return cfg, cfg.ValidateBasic()
}

func initChain(cfg *config.Config, treasury, realm string) error {
	// Only the explicit provisioning command may create a chain directory.
	if err := os.Mkdir(cfg.RootDir, 0700); err != nil {
		return err
	}
	if err := cfg.EnsureDirs(); err != nil {
		return err
	}
	pv := cfg.Consensus.PrivValidator
	signer, err := local.GeneratePersistedFileKey(pv.LocalSignerPath())
	if err != nil {
		return err
	}
	if _, err := state.GeneratePersistedFileState(pv.SignStatePath()); err != nil {
		return err
	}
	if _, err := p2p.GeneratePersistedNodeKey(cfg.NodeKeyFile()); err != nil {
		return err
	}
	return convert(os.Stdin, os.Stdout, signer.PubKey, treasury, realm)
}

func serve(cfg *config.Config, genesis string) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	// The default full GenesisDoc provider preserves InitialHeight on v1.8.1.
	// The streaming provider is intended for large chains and drops this field.
	doc, err := bft.GenesisDocFromFile(genesis)
	if err != nil || doc.ChainID != "dev" || len(doc.Validators) != 1 {
		return errors.New("expected single-validator dev genesis")
	}
	pv := cfg.Consensus.PrivValidator
	key, err := local.LoadFileKey(pv.LocalSignerPath())
	if err != nil || key.PubKey.Address() != doc.Validators[0].Address {
		return errors.New("wrong validator")
	}
	if _, err := state.LoadFileState(pv.SignStatePath()); err != nil {
		return err
	}
	if _, err := os.Stat(cfg.NodeKeyFile()); err != nil {
		return err
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
	ev := events.NewEventSwitch()
	cfg.LocalApp, err = gnoland.NewApp(cfg.RootDir, gnoland.GenesisAppConfig{}, cfg.Application, ev, log, 0)
	if err != nil {
		return err
	}
	defer cfg.LocalApp.Close()
	n, err := node.DefaultNewNode(cfg, genesis, ev, log)
	if err != nil {
		return err
	}
	if err := n.Start(); err != nil {
		return err
	}
	<-ctx.Done()
	return n.Stop()
}

func run(args []string) error {
	if len(args) != 4 {
		return errors.New("expected init DIR TREASURY REALM or run DIR RPC-PORT GENESIS")
	}
	dir, err := filepath.Abs(args[1])
	if err != nil {
		return err
	}
	switch args[0] {
	case "init":
		cfg, err := configure(dir, "26657")
		if err != nil {
			return err
		}
		return initChain(cfg, args[2], args[3])
	case "run":
		cfg, err := configure(dir, args[2])
		if err != nil {
			return err
		}
		return serve(cfg, args[3])
	default:
		return errors.New("unknown command")
	}
}

func main() {
	syscall.Umask(0077)
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
