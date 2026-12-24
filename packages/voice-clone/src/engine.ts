import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

type Request = { command: 'setup' } | {
  command: 'speak'
  text: string
  reference: string
  prompt?: string
  seed: number
  output: string
}

export type Engine = (request: Request) => void

export const voxcpm2: Engine = request => {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('This VoxCPM2 backend needs Apple Silicon and native arm64 Node.js')
  }
  const cwd = fileURLToPath(new URL('../', import.meta.url))
  const env = { ...process.env, HF_HUB_DISABLE_TELEMETRY: '1', HF_HUB_DISABLE_IMPLICIT_TOKEN: '1' }
  const setup = request.command === 'setup'
  // Only setup may install packages or fetch weights. Inference uses the local environment.
  const child = spawnSync(setup ? 'uv' : '.venv/bin/python',
    setup ? ['run', '--locked', 'python', 'src/voxcpm2.py'] : ['src/voxcpm2.py'], {
      cwd, input: JSON.stringify(request), stdio: ['pipe', 'inherit', 'inherit'],
      env: setup ? env : { ...env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
    })
  if (child.error) {
    if ('code' in child.error && child.error.code === 'ENOENT') {
      throw new Error(setup ? 'Install uv first' : 'Run voice-clone setup first')
    }
    throw child.error
  }
  if (child.status !== 0) throw new Error('VoxCPM2 failed' + (child.signal ? ' (' + child.signal + ')' : ''))
}
