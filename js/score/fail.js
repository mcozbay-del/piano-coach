// A file the app cannot use, with the reason, so that the page can explain it.
export class Unreadable extends Error {
  constructor(why) { super(why); this.why = why; }
}
export function fail(why) { throw new Unreadable(why); }
