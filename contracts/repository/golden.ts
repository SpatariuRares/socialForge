// The golden cases of golden/cases.json, written by ReelForge 0.16.0 (golden/generate.py) with
// the real git and no fake, and read by the tests of packages/forge (test/repository, test/content).
// Plain TypeScript, no imports outside this folder.
//
// A case is a project (`files`) whose content/ is a git repo of its own with a local bare remote,
// remote.git: `setup` writes files and runs git commands in order, then the steps run
// `reelforge <argv>` from <ROOT>. Every git command, of the setup and of the engine, runs with
// `git_env` (author, committer, their dates, HOME and a global gitconfig under <ROOT>, no system
// gitconfig), so the commits and their hashes are the same on both engines. `git` is the git the
// engine finds: the real one, `fake` (`fakebin/git`, `fake_git`, which always fails) or `none`.
//
// After each step `expected` keeps stdout, stderr, the exit code and the state of git: `head`
// (`git show -s --format=%H%n%P%n%an <%ae> %aI%n%cn <%ce> %cI%n%B HEAD`), `changed`
// (`git diff-tree --root --no-commit-id -r --name-status --no-renames HEAD`), `tree`
// (`git ls-tree -r HEAD`), `status` (`git status --porcelain=v1 -uall`) and `remote` (the refs of
// remote.git, `git for-each-ref --format=%(refname) %(objectname)`). `before` is that state after
// the setup. <ROOT> is the root of the case (its real path).

/** One operation of the setup: files written (with modes), or a git command run in `cwd`. */
export type SetupOp =
  | { write: Record<string, string>; mode?: Record<string, number> }
  | { git: string[]; cwd: string }

/** The state of git: every key is the text git printed; empty when content/ is not a repo. */
export interface GitState {
  head?: string
  changed?: string
  tree?: string
  status?: string
  remote?: string
}

export interface Expected extends GitState {
  stdout: string
  stderr: string
  exit: number
}

export interface Step {
  argv: string[]
  expected: Expected
}

export interface Case {
  case: string
  files: Record<string, string>
  setup: SetupOp[]
  git: 'real' | 'fake' | 'none'
  fake_git?: string
  before: GitState
  steps: Step[]
}

/** golden/cases.json */
export interface CasesFile {
  /** The fixed environment of every git command, with <ROOT>. */
  git_env: Record<string, string>
  /** `git --version` of the machine that wrote the cases. */
  git_version: string
  cases: Case[]
}
