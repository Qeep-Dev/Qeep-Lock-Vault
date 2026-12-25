/*
 * Local end-to-end reconciliation (AC-36 anvil part, DR-29): compiled contracts on anvil (127.0.0.1 only,
 * chain 31337), real WOTS+ signatures from @qeep/sdk with PUBLIC TEST SEED A, the RPC source, and the
 * Phase 2 indexer and read model. Skipped (reported as skipped) when the anvil binary is not available.
 */
import { qVaultAbi, qVaultFactoryAbi, qVaultFactoryBytecode } from '@qeep/abi';
import { tables, withTx, type DbHandle } from '@qeep/db';
import { createTestDb } from '@qeep/db/testing';
import {
  ChangeKind,
  ETH,
  LeafJournal,
  cancelAction,
  encodeChangeData,
  memoryStore,
  queueChangeAction,
  requestAction,
  signAction,
  spillAction,
  treeFromLeaves,
  viemVaultReader,
  type Action,
  type ChainReader,
  type QKeyTree,
} from '@qeep/sdk';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { createPublicClient, createWalletClient, http, parseEther, parseEventLogs, type Address, type Hex, type PublicClient, type WalletClient } from 'viem';
import { foundry } from 'viem/chains';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Indexer, RpcChainSource } from '../src/index';

const ANVIL = [join(homedir(), '.foundry', 'bin', 'anvil'), 'anvil'].find((p) => (p.includes('/') ? existsSync(p) : spawnSync('which', [p]).status === 0));
const PORT = 18545 + Math.floor(Math.random() * 1000);
const URL = `http://127.0.0.1:${PORT}`;
const vec = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'packages', 'sdk', 'test-vectors', 'qkey-a.json'), 'utf8'));
const seed = Uint8Array.from(Buffer.from((vec.seed as string).slice(2), 'hex'));

let anvil: ChildProcess | undefined;
let pub: PublicClient;
let accounts: Address[];
let tree: QKeyTree;

const wallet = (account: Address): WalletClient => createWalletClient({ chain: foundry, transport: http(URL), account });

async function waitFor(fn: () => Promise<unknown>, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}

describe.skipIf(!ANVIL)('anvil end-to-end: contracts → RPC source → indexer', () => {
  beforeAll(async () => {
    anvil = spawn(ANVIL!, ['--host', '127.0.0.1', '--port', String(PORT), '--chain-id', '31337', '--silent'], { stdio: 'ignore' });
    pub = createPublicClient({ chain: foundry, transport: http(URL), pollingInterval: 50 });
    await waitFor(() => pub.getChainId());
    accounts = (await pub.request({ method: 'eth_accounts' as never })) as Address[];
    tree = treeFromLeaves(vec.pubSeed, vec.leaves);
  });

  afterAll(() => {
    anvil?.kill();
  });

  it('indexes a full lifecycle signed with real WOTS+ keys', async () => {
    const [deployer, creator, backup, cancelAddr, tk, dest, newBackup, relayer] = accounts;
    const send = async (from: Address, req: Parameters<WalletClient['writeContract']>[0]) => {
      const hash = await wallet(from).writeContract({ ...req, account: from, chain: foundry } as never);
      const r = await pub.waitForTransactionReceipt({ hash });
      expect(r.status).toBe('success');
      return r;
    };
    const time = async (s: number) => {
      await pub.request({ method: 'evm_increaseTime' as never, params: [s] as never });
      await pub.request({ method: 'evm_mine' as never, params: [] as never });
    };

    // Deploy and create a vault.
    const dHash = await wallet(deployer).deployContract({ abi: qVaultFactoryAbi, bytecode: qVaultFactoryBytecode as Hex, args: [deployer, [], false, 0n, 0n], account: deployer, chain: foundry });
    const dRec = await pub.waitForTransactionReceipt({ hash: dHash });
    const factory = dRec.contractAddress!;
    const cRec = await send(creator, { address: factory, abi: qVaultFactoryAbi, functionName: 'createVault', args: [tree.root, tree.pubSeed, backup, cancelAddr, 3600n, [tk]] } as never);
    const created = parseEventLogs({ abi: qVaultFactoryAbi, logs: cRec.logs, eventName: 'VaultCreated' })[0];
    const vault = created.args.vault as Address;
    expect(created.args.pubSeed).toBe(tree.pubSeed);
    await wallet(creator).sendTransaction({ to: vault, value: parseEther('5'), account: creator, chain: foundry }).then((h) => pub.waitForTransactionReceipt({ hash: h }));

    // Q-Key: journal + chain reader (signing values read from chain, DR-04).
    const reader: ChainReader = viemVaultReader(pub, vault);
    const journal = new LeafJournal(memoryStore(LeafJournal.initial(tree.root, 0n)));
    const qkey = async (build: (ctx: Awaited<ReturnType<ChainReader['state']>>) => Action) => {
      const st = await reader.state();
      const signed = await signAction(seed, tree, journal, reader, build({ ...st, validUntil: undefined } as never));
      return signed;
    };
    const vu = async () => (await reader.state()).timestamp + 3600n;
    const qsigArg = (q: { leafIndex: number; sig: Hex[]; proof: Hex[]; validUntil: bigint }) => ({ leafIndex: q.leafIndex, sig: q.sig, proof: q.proof, validUntil: q.validUntil });

    const request = async (amount: bigint) => {
      const v = await vu();
      const s = await qkey((st) => requestAction(st, { asset: ETH, to: dest, amount, delay: 3600n }, v));
      // Anyone may relay a Q-Key action; the relayer has no authority of its own.
      await send(relayer, { address: vault, abi: qVaultAbi, functionName: 'requestWithdraw', args: [ETH, dest, amount, 3600n, qsigArg(s.qsig)] } as never);
      await journal.markConfirmed(s.qsig.leafIndex);
    };

    await request(parseEther('1')); // 1: flagged then executed
    await request(parseEther('1')); // 2: cancelled by the cancel-only address
    await request(parseEther('1')); // 3: cancelled with the Q-Key
    await send(tk, { address: vault, abi: qVaultAbi, functionName: 'flag', args: [1n, 1800n] } as never);
    await send(cancelAddr, { address: vault, abi: qVaultAbi, functionName: 'cancelByAddress', args: [2n] } as never);
    {
      const v = await vu();
      const s = await qkey((st) => cancelAction(st, 3n, v));
      await send(relayer, { address: vault, abi: qVaultAbi, functionName: 'cancel', args: [3n, qsigArg(s.qsig)] } as never);
    }
    await time(3600 + 1800);
    await send(relayer, { address: vault, abi: qVaultAbi, functionName: 'execute', args: [1n] } as never);

    // Backup address change through MAX_DELAY, then materialized by anyone.
    {
      const data = encodeChangeData(ChangeKind.BACKUP, newBackup);
      const v = await vu();
      const s = await qkey((st) => queueChangeAction(st, ChangeKind.BACKUP, data, v));
      await send(relayer, { address: vault, abi: qVaultAbi, functionName: 'queueChange', args: [ChangeKind.BACKUP, data, qsigArg(s.qsig)] } as never);
    }
    await request(parseEther('1')); // 4: closed by Spill
    await time(7 * 24 * 3600);
    await send(relayer, { address: vault, abi: qVaultAbi, functionName: 'applyDueChanges', args: [] } as never);
    {
      const v = await vu();
      const s = await qkey((st) => spillAction(st, v));
      await send(relayer, { address: vault, abi: qVaultAbi, functionName: 'spill', args: [qsigArg(s.qsig)] } as never);
    }
    expect(await pub.getBalance({ address: newBackup })).toBeGreaterThanOrEqual(parseEther('10000') + parseEther('4'));
    await pub.request({ method: 'anvil_mine' as never, params: ['0x20'] as never });

    // Index everything through the RPC source.
    const h: DbHandle = await createTestDb();
    try {
      const src = await RpcChainSource.connect(URL, 31337, { maxLogRange: 1000 });
      const idx = new Indexer(h, src, { chainId: 31337, factory: factory.toLowerCase() as Hex, startBlock: Number(dRec.blockNumber), fallbackDepth: 0 });
      await idx.runUntilIdle();
      const t = tables;
      const snap = await withTx(
        h,
        async (tx) => ({
          vault: (await tx.select().from(t.vault))[0],
          requests: await tx.select().from(t.withdrawalRequest).orderBy(asc(t.withdrawalRequest.requestId)),
          changes: await tx.select().from(t.pendingChange),
          events: await tx.select().from(t.vaultEvent).where(eq(t.vaultEvent.removed, false)).orderBy(asc(t.vaultEvent.seq)),
          tks: await tx.select().from(t.vaultTimekeeper),
        }),
        { readOnly: true },
      );
      expect(snap.vault).toMatchObject({ address: vault.toLowerCase(), root: tree.root, backup: newBackup.toLowerCase(), cancelAddr: cancelAddr.toLowerCase(), defaultDripS: 3600, requestEpoch: 1, leavesUsed: 7 });
      expect(snap.tks.map((x) => x.address)).toEqual([tk.toLowerCase()]);
      expect(snap.requests.map((r) => [r.requestId, r.status, r.closedVia])).toEqual([
        ['1', 'executed', 'execute'],
        ['2', 'cancelled', 'cancel_addr'],
        ['3', 'cancelled', 'qkey'],
        ['4', 'cancelled', 'spill'],
      ]);
      expect(snap.requests[0].extensionCount).toBe(1);
      expect(snap.changes.map((c) => [c.kind, c.status])).toEqual([['BACKUP', 'applied']]);
      const names = snap.events.map((e) => e.name);
      for (const n of ['VaultCreated', 'EthReceived', 'LeafUsed', 'WithdrawRequested', 'WithdrawFlagged', 'WithdrawCancelled', 'WithdrawExecuted', 'ChangeQueued', 'ChangeApplied', 'Spilled', 'SpillAsset'])
        expect(names).toContain(n);
      const actions = snap.events.filter((e) => e.name === 'LeafUsed').map((e) => (e.args as { action: string }).action);
      expect(actions).toEqual(['REQUEST', 'REQUEST', 'REQUEST', 'CANCEL', 'QUEUE_CHANGE', 'REQUEST', 'SPILL']);
      const vias = snap.events.filter((e) => e.name === 'WithdrawCancelled').map((e) => (e.args as { via: string }).via);
      expect(vias).toEqual(['cancel_addr', 'qkey']);
      // a re-run is idle and adds nothing
      const again = await idx.runOnce();
      expect(again.kind).toBe('idle');
    } finally {
      await h.close();
    }
  });

  it('after a reorg on anvil the read model equals a from-scratch index of the new chain (AC-36)', async () => {
    const [deployer, creator, backup, cancelAddr, tk, dest] = accounts;
    const mine = (n: number) => pub.request({ method: 'anvil_mine' as never, params: [`0x${n.toString(16)}`] as never });
    const done = async (hash: Hex) => {
      const r = await pub.waitForTransactionReceipt({ hash });
      expect(r.status).toBe('success');
      return r;
    };
    const w = (from: Address) => ({ account: from, chain: foundry });
    const dep = await done(await wallet(deployer).deployContract({ abi: qVaultFactoryAbi, bytecode: qVaultFactoryBytecode as Hex, args: [deployer, [], false, 0n, 0n], ...w(deployer) }));
    const factory = dep.contractAddress!;
    const cRec = await done(
      await wallet(creator).writeContract({ address: factory, abi: qVaultFactoryAbi, functionName: 'createVault', args: [tree.root, tree.pubSeed, backup, cancelAddr, 3600n, [tk]], ...w(creator) }),
    );
    const vault = parseEventLogs({ abi: qVaultFactoryAbi, logs: cRec.logs, eventName: 'VaultCreated' })[0].args.vault as Address;
    const reader: ChainReader = viemVaultReader(pub, vault);
    const deposit = async (v: bigint) => done(await wallet(creator).sendTransaction({ to: vault, value: v, ...w(creator) }));
    // Each branch signs with its own journal: the leaf used on the dropped branch is unused on the new one.
    const request = async (amount: bigint) => {
      const st = await reader.state();
      const { qsig: q } = await signAction(seed, tree, new LeafJournal(memoryStore(LeafJournal.initial(tree.root, 0n))), reader, requestAction(st, { asset: ETH, to: dest, amount, delay: 3600n }, st.timestamp + 3600n));
      const sig = { leafIndex: q.leafIndex, sig: q.sig, proof: q.proof, validUntil: q.validUntil };
      await done(await wallet(creator).writeContract({ address: vault, abi: qVaultAbi, functionName: 'requestWithdraw', args: [ETH, dest, amount, 3600n, sig] as never, ...w(creator) }));
    };
    const indexer = async (h: DbHandle) =>
      new Indexer(h, await RpcChainSource.connect(URL, 31337, { maxLogRange: 1000 }), {
        chainId: 31337,
        factory: factory.toLowerCase() as Hex,
        startBlock: Number(dep.blockNumber),
        confirmation: 'head', // as on 46630 (DR-27)
        fallbackDepth: 0,
      });
    const model = (h: DbHandle) =>
      withTx(
        h,
        async (tx) => ({
          vaults: await tx.select().from(tables.vault),
          requests: await tx.select().from(tables.withdrawalRequest).orderBy(asc(tables.withdrawalRequest.requestId)),
          events: (await tx.select().from(tables.vaultEvent).where(eq(tables.vaultEvent.removed, false)).orderBy(asc(tables.vaultEvent.blockNumber), asc(tables.vaultEvent.logIndex))).map(({ seq: _s, ...e }) => e),
        }),
        { readOnly: true },
      );

    await deposit(parseEther('5'));
    const fork = await pub.request({ method: 'evm_snapshot' as never, params: [] as never });
    const live = await createTestDb();
    const scratch = await createTestDb();
    try {
      await request(parseEther('1'));
      await deposit(parseEther('3'));
      const ix = await indexer(live);
      await ix.runUntilIdle();
      const dropped = await model(live);
      expect(dropped.requests.map((r) => [r.amount, r.status])).toEqual([[parseEther('1').toString(), 'pending']]);

      // The chain drops those blocks and continues differently, two blocks longer.
      expect(await pub.request({ method: 'evm_revert' as never, params: [fork] as never })).toBe(true);
      await request(parseEther('2'));
      await done(await wallet(cancelAddr).writeContract({ address: vault, abi: qVaultAbi, functionName: 'cancelByAddress', args: [1n], ...w(cancelAddr) }));
      await mine(2);
      await ix.runUntilIdle();
      const after = await model(live);
      expect(after.requests.map((r) => [r.amount, r.status])).toEqual([[parseEther('2').toString(), 'cancelled']]);

      await (await indexer(scratch)).runUntilIdle();
      expect(after).toEqual(await model(scratch));
    } finally {
      await live.close();
      await scratch.close();
    }
  });
});
