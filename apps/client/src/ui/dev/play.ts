/** Dev only: plays the job on the screen through its own controls, as a hand would. */
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const all = (q: string) => [...document.querySelectorAll<HTMLElement>(q)];
const press = (el: HTMLElement | undefined, type: string) => el?.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));

export async function playJob(kind: string): Promise<boolean> {
  const done = () => document.querySelector('.task.is-done') !== null || !document.querySelector('.task');
  for (let i = 0; i < 400 && !done(); i++) {
    if (kind === 'hammer') {
      const at = parseFloat(all('.swing b')[0]?.style.left ?? '0');
      const zone = all('.swing span')[0]!.style;
      if (at > parseFloat(zone.left) && at < parseFloat(zone.left) + parseFloat(zone.width)) press(all('.job-hammer .btn')[0], 'pointerdown');
      await wait(16);
    } else if (kind === 'pump') { press(all('.handle.up')[0], 'pointerdown'); await wait(120); }
    else if (kind === 'sort') { const want = document.querySelector('.parcel-line .now [aria-label]')?.getAttribute('aria-label'); all('.boxes button').find((b) => b.textContent === want)?.click(); await wait(150); }
    else if (kind === 'morse') {
      const key = all('.key')[0]!;
      key.setPointerCapture = () => undefined;
      const long = document.querySelector('.strip .now')?.classList.contains('long');
      press(key, 'pointerdown'); await wait(long ? 420 : 60); press(key, 'pointerup'); await wait(150);
    } else if (kind === 'dial') {
      const want = Number(document.querySelector('.combination .now')?.textContent);
      if (Number(document.querySelector('.dial b')?.textContent) === want) await wait(500);
      else { all('.dial-row button')[1]!.click(); await wait(20); }
    } else if (kind === 'sweep') { all('.job-sweep button:not(.gone)')[0]?.click(); await wait(40); }
  }
  return done();
}
