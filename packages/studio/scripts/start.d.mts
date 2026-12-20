/** Types of the launch command (start.mjs), for the tests. */
export function newest(path: string): number
export function needsBuild(packageDir: string): boolean
export function supportedNode(version: string): boolean
export function signalForwarder(child: { kill(signal: string): unknown }, options: { terminal: boolean }): (signal: string) => void
