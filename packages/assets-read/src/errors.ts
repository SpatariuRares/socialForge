/** The stop of a reader: its message is the one line a command prints on stderr before exit
 * code 1. The packages that wrote the files (media-gen, presenter) keep their own error class
 * and give their readers through `rethrownAs`, so their callers still catch theirs. */
export class AssetsReadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}

/** `fn`, with each AssetsReadError it throws thrown again as `Stop`, with the same message;
 * every other error untouched. */
export function rethrownAs<A extends unknown[], R>(Stop: new (message: string) => Error, fn: (...args: A) => R): (...args: A) => R {
  return (...args: A): R => {
    try {
      return fn(...args)
    } catch (error) {
      if (error instanceof AssetsReadError) throw new Stop(error.message)
      throw error
    }
  }
}
