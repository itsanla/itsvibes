// Tombol Hentikan hanya menghentikan giliran utama; sub-agent hidup terus sampai dihentikan sendiri (stopAgent).
// Memakai Claude Code sungguhan (kuota langganan, model haiku), jadi jalankan seperlunya.
// Pakai: ITSVIBES_STATE=/folder/sementara ITSVIBES_SOURCE=<id sumber Claude> ITSVIBES_WORK=/folder/kerja node test/stop-agent.ts
process.env.ITSVIBES_BROWSER = '0'
const { Run } = await import('../src/runner.ts')
const { deleteSessionFiles, findFile } = await import('../src/sessions.ts')
import type { AgentInfo, PermissionMode, ServerMessage } from '../../shared/protocol.ts'

const source = process.env.ITSVIBES_SOURCE ?? 'claude'
let failed = 0
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) failed++
  console.log(`  [${cond ? 'LOLOS' : 'GAGAL'}] ${name}${extra ? ' ' + extra : ''}`)
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const until = async (f: () => boolean, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (f()) return true
  return false
}

const cmd = (s: number) => `python3 -c "import time; time.sleep(${s}); print('BERES')"`
function start(mode: PermissionMode) {
  const hub = {
    events: { toSubscribers() {}, toAll() {}, notify() {}, started() {}, viewed: () => [], appCount: () => 0 },
    pickModel: (_: string, model: string) => ({ model }), modelPicker: () => ({}), moved: () => false, sourceLabel: String,
    register() {}, remove() {}, refreshPlan: async () => undefined,
  }
  return new Run(hub as never, { cwd: process.env.ITSVIBES_WORK!, mode, model: 'haiku', source: source as never, compactWindow: 200_000 })
}
async function finish(run: ReturnType<typeof start>) {
  const closed = new Promise<void>(r => run.afterClose(r))
  run.stop()
  await closed
  const f = findFile(run.sessionId)
  if (f) deleteSessionFiles(f)
}

async function scenario(background: boolean, stop: boolean) {
  console.log(`== agen ${background ? 'latar' : 'yang ditunggu giliran utama'}, ${stop ? 'dihentikan sendiri' : 'dibiarkan selesai'}`)
  const run = start('bypassPermissions')
  const agent = (): AgentInfo | undefined => (run.statusMessage() as Extract<ServerMessage, { t: 'status' }>).agents?.[0]
  run.send(`Call the Agent tool exactly once with subagent_type general-purpose, description "uji", run_in_background ${background}, prompt: Run this bash command in the foreground with timeout 60000 and reply with its output: ${cmd(15)}` +
    (background ? `\nRight after launching it, run this yourself with Bash in the foreground, timeout 60000: ${cmd(40)}` : ''))
  ok('agen berjalan dan bisa dihentikan', await until(() => agent()?.status === 'running' && !!agent()?.stoppable))
  await sleep(5000)
  ok('giliran utama masih bekerja', run.status === 'running', run.status)
  const t = Date.now()
  await run.interrupt()
  ok('giliran utama berhenti', await until(() => run.status === 'idle', 5000), `(${Date.now() - t} ms)`)
  await sleep(2000)
  ok('agen tetap berjalan', agent()?.status === 'running', agent()?.status)
  if (stop) {
    ok('stopAgent diterima', await run.stopAgent(agent()!.id))
    ok('agen dihentikan', await until(() => agent()?.status === 'stopped', 5000), agent()?.status)
    ok('stopAgent kedua ditolak', !(await run.stopAgent(agent()!.id)))
  } else {
    ok('agen selesai sendiri', await until(() => agent()?.status === 'done', 40_000), agent()?.status)
    ok('hasil agen utuh', JSON.stringify(run.agentItems(agent()!.id)).includes('BERES'))
  }
  await finish(run)
}

// sub-agent latar minta izin saat giliran utama sudah selesai; menjawabnya tidak boleh membuat sesi tampak bekerja terus
async function permission() {
  console.log('== izin sub-agent ditolak setelah giliran utama selesai')
  const run = start('default')
  const st = () => run.statusMessage() as Extract<ServerMessage, { t: 'status' }>
  run.send(`Call the Agent tool exactly once with subagent_type general-purpose, description "uji", run_in_background true, prompt: Run this bash command once: ${cmd(1)} . If it is denied, reply DITOLAK and stop. After launching it, reply OK and end your turn immediately.`)
  ok('izin diminta, giliran utama selesai', await until(() => st().status === 'waiting' && !st().turnSince), st().status)
  ok('izin dijawab', run.answer({ requestId: st().pending[0].id, behavior: 'deny' }))
  ok('status kembali menganggur', st().status === 'idle', st().status)
  await finish(run)
}

await Promise.all([permission(), scenario(true, true), scenario(true, false), scenario(false, true), scenario(false, false)])
console.log(failed ? `${failed} GAGAL` : 'semua lolos')
process.exit(failed ? 1 : 0)
