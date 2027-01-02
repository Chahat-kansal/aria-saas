// A real change must never be skipped; a note must not cost a build.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const script = join(process.cwd(), 'scripts/vercel-ignore.sh'); let dir = ''; const sha: Record<string, string> = {}
// A push hands its hooks GIT_DIR and friends. Passed on, every git command below ran on the real repository instead of the pretend one (2 Jan 2027).
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))) as NodeJS.ProcessEnv
const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: dir, encoding: 'utf8', env: clean }).trim()
const commit = (name: string, file: string) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), name); git('add', '-A'); git('commit', '-qm', name); sha[name] = git('rev-parse', 'HEAD') }
const builds = (head: string, since: string | undefined, ref = 'main', msg = 'x') => { git('checkout', '-q', head); return spawnSync('bash', [script], { cwd: dir, env: { PATH: process.env.PATH!, NODE_ENV: 'test', HOME: dir, VERCEL_GIT_COMMIT_REF: ref, VERCEL_GIT_COMMIT_MESSAGE: msg, ...(since === undefined ? {} : { VERCEL_GIT_PREVIOUS_SHA: since }) } }).status === 1 }
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'vi-')); git('init', '-q'); if (git('rev-list', '--all', '--count') !== '0') throw new Error('not the pretend repository'); commit('live', 'src/a.ts'); commit('code', 'src/b.ts'); commit('note', 'docs/n.md'); commit('spec', 'e2e/x.spec.ts') })

describe('what Vercel builds', () => {
  it('vercel.json asks this script', () => expect(JSON.parse(readFileSync('vercel.json', 'utf8')).ignoreCommand).toBe('bash scripts/vercel-ignore.sh'))
  it('main: notes and tests alone are not built', () => expect(builds(sha.spec, sha.code)).toBe(false))
  it('main: a code change under a later note is built', () => { expect(builds(sha.note, sha.live)).toBe(true); expect(builds(sha.code, sha.live)).toBe(true) })
  it('main: when it cannot tell, it builds', () => { for (const s of [undefined, '', '0'.repeat(40)]) expect(builds(sha.spec, s)).toBe(true); expect(builds(sha.spec, sha.spec)).toBe(true) })
  it('a branch: only when asked', () => { expect(builds(sha.code, sha.live, 'x')).toBe(false); expect(builds(sha.code, sha.live, 'x', 'y [preview]')).toBe(true) })
})
