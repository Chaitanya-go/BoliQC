import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { formatSpec, getTemplate } from '../engine';
import { handleUtterance } from '../controller';

/** Shown once by itself on a browser that has never seen BoliQC (a mentor's or judge's first visit). */
export const HELP_SEEN_KEY = 'boliqc-help-seen';

/** What to say, what happens. `say` is what the Try button sends through the same engine as the mic. */
export const TRY: Array<{ group: string; say: string; shows: string }> = [
  { group: 'Who', say: 'inspector Ramesh', shows: 'Fills the Inspector column of every row from now on' },
  { group: 'Start', say: 'machine teen lot chaar sau nau part ek', shows: 'Now inspecting CNC-03 · Lot B409 · Part 1' },
  { group: 'A reading', say: 'bore bayalis point zero teen pass', shows: 'Bore Ø 42.03 → PASS, row filled' },
  { group: 'In English', say: 'OD fifty six point zero two', shows: 'OD 56.02: the result comes from the drawing (PASS)' },
  { group: 'Several at once', say: 'length 120.05 depth 15.02', shows: 'Two rows in one breath' },
  { group: 'Change your mind', say: 'depth 15.07 nahi ruko 15.02', shows: 'Only 15.02 is logged' },
  { group: 'Out of spec', say: 'part do bore 42.08', shows: 'FAIL, and a shift-lead alert: "Tool offset check karo"' },
  { group: 'Misheard number', say: 'bore 420.8', shows: '"Did you mean 42.08?" Then say haan, nahi, or the right number' },
  { group: 'Fix a logged row', say: 'arre nahi, bore 42.04', shows: 'The last Bore row of this part is corrected to 42.04 PASS (old value kept in the note). Works for a wrong machine, lot or part too: "arre nahi, machine chaar"' },
  { group: 'Undo', say: 'peeche karo', shows: 'The last voice row is removed (also "undo karo")' },
  { group: 'Visual defect', say: 'scratch hai reject', shows: 'Visual → Scratch → FAIL (also burr, dent)' },
  { group: 'Chatter', say: 'chai le aao yaar', shows: 'Ignored: nothing is logged' },
];

/**
 * "How to use" card: what BoliQC is, how to speak to it, phrases to try (with a Try button that runs
 * them through the same engine as the mic), and the words it knows for the current template.
 */
export function HelpCard({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const templateId = useStore((s) => s.templateId);
  useStore((s) => s.dims); // the dimension list follows the Dimensions editor
  const template = getTemplate(templateId);

  useEffect(() => {
    dialog.current?.showModal();
    try { localStorage.setItem(HELP_SEEN_KEY, '1'); } catch { /* private mode */ }
  }, []);

  const tryIt = (say: string) => { dialog.current?.close(); handleUtterance(say, 'demo'); };

  return (
    <dialog ref={dialog} className="dims-dialog help-dialog" onClose={onClose} aria-labelledby="help-title">
      <div className="help-body">
        <header className="help-head">
          <h2 id="help-title">BoliQC · say the reading, get the row</h2>
          <p>
            A QC inspector on a CNC shop floor has oily hands and a gauge in one hand, so readings end up on paper and are
            often filled in later. With BoliQC he just <b>says it, in Hinglish or English</b>. The app fills the inspection
            sheet, checks the reading against the drawing, alerts the shift lead on a FAIL, and keeps a tamper-evident audit
            trail. <b>It never guesses a number:</b> anything doubtful is asked back.
          </p>
        </header>

        <section className="help-section">
          <h3>How to start</h3>
          <ol className="help-steps">
            <li><b>Hold</b> the mic button (or the spacebar), speak, release. Or press <b>Lock</b> for hands-free and just talk.</li>
            <li>Pause 1–2 seconds between readings. Say the numbers the way you normally would: <i>bayalis point zero teen</i>, or <i>forty two point zero three</i>.</li>
            <li>No mic, or a loud room? Press <b>Try</b> below, or type in the box at the bottom. It goes through the same engine.</li>
          </ol>
        </section>

        <section className="help-section">
          <h3>Try saying</h3>
          <table className="help-table">
            <tbody>
              {TRY.map((t) => (
                <tr key={t.group}>
                  <th scope="row">{t.group}</th>
                  <td className="help-say">"{t.say}"</td>
                  <td className="muted">{t.shows}</td>
                  <td><button type="button" className="help-try" onClick={() => tryIt(t.say)} aria-label={`Try: ${t.say}`}>Try</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="help-section help-cols">
          <div>
            <h3>Words it knows</h3>
            <ul className="help-list">
              <li><b>Who:</b> inspector + name · <b>Where:</b> machine, lot / batch, part</li>
              <li><b>What</b> ({template.name}): {template.specs.map((s) => `${s.label} ${formatSpec(s)}`).join(' · ')}. Your own names can be added under <i>Dimensions</i>.</li>
              <li><b>Result:</b> pass, fail, rework, reject. Not said? The drawing decides, marked "(auto)".</li>
              <li><b>Answers:</b> haan, nahi, ruko · <b>Fix:</b> "arre nahi …" · <b>Undo:</b> peeche karo, undo karo</li>
              <li><b>Numbers:</b> Hindi or English, "point" for decimals, digit by digit is fine</li>
              <li><b>Extra columns:</b> add a column "Operator", then say "operator Ramesh": every row from then on carries it</li>
            </ul>
          </div>
          <div>
            <h3>Behind the scenes</h3>
            <ul className="help-list">
              <li><b>Speech:</b> Sarvam (Indian languages) through our server; Chrome as the automatic fallback</li>
              <li><b>Noise:</b> a small speech-vs-noise model on this device, so machine noise is never sent</li>
              <li><b>Numbers:</b> plain rules, not an AI model: exact, under 1 ms, over 200 automated tests</li>
              <li><b>Checks:</b> impossible values, missing decimals, too many decimals and far-off readings are asked back</li>
              <li><b>Proof:</b> each row gets a time and a SHA-256 hash of the audio</li>
              <li><b>Out:</b> .xlsx, Copy for Sheets, or straight into Google Sheets with the extension</li>
            </ul>
          </div>
        </section>

        <section className="help-section">
          <h3>On screen</h3>
          <ul className="help-list help-grid">
            <li><b>Sheet:</b> click any cell to edit by hand; <i>+ Column</i> adds your own column; drag ⋮⋮ to reorder columns</li>
            <li><b>Dimensions:</b> your shop's own dimension names, the words inspectors say for them, and the drawing specs</li>
            <li><b>Templates:</b> in-process CNC patrol, final visual check (PDI), incoming inspection (IQC)</li>
            <li><b>Patrol mode:</b> big digits, readable from a distance on a tablet at the machine</li>
            <li><b>Shift-lead alerts:</b> FAIL / REWORK, inspector-vs-drawing disagreements, and drift ("insert check karo")</li>
            <li><b>Audit trail:</b> every row, correction and undo, with its time, hash and <i>Play clip</i></li>
            <li><b>Speech:</b> Sarvam / Chrome switch, and today's Sarvam usage and cost in the footer</li>
            <li><b>Export:</b> <i>.xlsx</i> with an audit sheet, or <i>Copy for Sheets</i></li>
          </ul>
        </section>
      </div>
      <footer className="dims-foot">
        <span className="muted small">Open this again any time: <b>How to use</b> in the top bar.</span>
        <span className="spacer" />
        <button type="button" onClick={() => window.print()} title="Prints this card on one A4 page (the Try buttons are left out)">Print (A4)</button>
        <form method="dialog"><button className="primary" autoFocus>Start</button></form>
      </footer>
    </dialog>
  );
}
