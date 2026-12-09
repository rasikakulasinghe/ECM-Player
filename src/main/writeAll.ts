/** `writeSync` may write less than asked: calls `write` until every byte is out. */
export function writeAll(write: (offset: number, length: number) => number, offset: number, length: number): void {
  let done = 0
  while (done < length) {
    const written = write(offset + done, length - done)
    if (written <= 0) throw new Error('Could not write the decoded frames (is the disk full?).')
    done += written
  }
}
