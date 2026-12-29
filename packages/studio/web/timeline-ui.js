// Zero-dependency Timeline Playback Bar, Step Tabs, Transcript Rail, Record-by-Step, and Edit Cues Drawer (#3115 Slice 5).

import {
  ALLOWED_CUE_PROPS,
  PLAYBACK_SPEEDS,
  findActiveTranscriptSegment,
  listTimelineSteps,
  parseCueProps,
} from './timeline-engine.js';

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

export function formatTimecode(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function renderStepTabs(doc, cues, activeStepIdx, onSelectStep) {
  const wrap = mk(doc, 'div', 'tk-tl-steps');
  wrap.setAttribute('role', 'tablist');
  wrap.setAttribute('aria-label', 'Timeline steps');
  const steps = listTimelineSteps(cues);
  for (const s of steps) {
    const btn = mk(doc, 'button', `btn-tiny${activeStepIdx === s.step_idx ? ' active' : ''}`, s.label);
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', activeStepIdx === s.step_idx ? 'true' : 'false');
    btn.onclick = () => onSelectStep(s.step_idx);
    wrap.appendChild(btn);
  }
  return wrap;
}

function renderTranscriptRail(doc, segments, currentTimeMs, onSeek) {
  const rail = mk(doc, 'div', 'tk-tl-transcript');
  rail.setAttribute('aria-label', 'Synced transcript');
  if (!segments || segments.length === 0) return rail;
  const active = findActiveTranscriptSegment(segments, currentTimeMs);
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const row = mk(doc, 'button', `tk-tl-transcript-line${i === active.index ? ' active' : ''}`);
    row.type = 'button';
    row.appendChild(mk(doc, 'span', 'tk-tl-ts', formatTimecode(seg.timestamp_ms)));
    let text = seg.text || seg.node?.title || '';
    if (!text && seg.node?.content_json) {
      try {
        const parsed = JSON.parse(seg.node.content_json);
        text = parsed.text || parsed.note || '';
      } catch {
        text = '';
      }
    }
    row.appendChild(mk(doc, 'span', 'tk-tl-text', text));
    row.onclick = () => onSeek(Number(seg.timestamp_ms) || 0);
    rail.appendChild(row);
  }
  return rail;
}

function renderEditCuesDrawer(doc, { cues, callbacks }) {
  const drawer = mk(doc, 'div', 'tk-tl-cues-drawer');
  drawer.setAttribute('aria-label', 'Edit timeline cues');
  if (cues.length === 0) {
    drawer.appendChild(mk(doc, 'p', 'muted', 'No cues recorded yet. Use "Record Step" to capture visual changes.'));
    return drawer;
  }
  const table = mk(doc, 'table', 'tk-layout-table');
  const thead = mk(doc, 'thead');
  const hr = mk(doc, 'tr');
  for (const h of ['Step', 'At (ms)', 'Target', 'Props', '']) hr.appendChild(mk(doc, 'th', '', h));
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = mk(doc, 'tbody');
  for (const cue of cues) {
    const tr = mk(doc, 'tr');
    tr.appendChild(mk(doc, 'td', '', cue.step_idx ?? '—'));
    tr.appendChild(mk(doc, 'td', '', String(cue.at_ms)));
    const targetLabel = cue.target_stroke_id
      ? `${cue.target_node_id} · stroke:${cue.target_stroke_id}`
      : cue.target_span_id
        ? `${cue.target_node_id} · span:${cue.target_span_id}`
        : cue.target_node_id;
    tr.appendChild(mk(doc, 'td', '', targetLabel));
    const props = parseCueProps(cue.props_json);
    const propSummary = Object.entries(props)
      .filter(([k]) => ALLOWED_CUE_PROPS.includes(k))
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join(', ');
    tr.appendChild(mk(doc, 'td', '', propSummary || '{}'));
    const actTd = mk(doc, 'td');
    const delBtn = mk(doc, 'button', 'btn-tiny', 'Delete');
    delBtn.type = 'button';
    delBtn.onclick = () => callbacks.onDeleteCue?.(cue);
    actTd.appendChild(delBtn);
    tr.appendChild(actTd);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  drawer.appendChild(table);
  return drawer;
}

/** Renders the complete Container Timeline bar: Step Tabs, Media Controls, Record by Step, Edit Cues drawer & Transcript rail. */
export function renderTimelineBar({
  doc = globalThis.document,
  targetEl,
  track = null,
  cues = [],
  player = null,
  transcriptSegments = [],
  drawerOpen = false,
  callbacks = {},
}) {
  if (!targetEl) return null;
  targetEl.textContent = '';
  const box = mk(doc, 'section', 'tk-timeline-bar');
  box.setAttribute('aria-label', 'Container timeline');

  if (!track) {
    const empty = mk(doc, 'div', 'tk-tl-row');
    empty.appendChild(mk(doc, 'span', 'muted', 'No timeline track on this container.'));
    const addBtn = mk(doc, 'button', 'btn-tiny', '+ Add Timeline');
    addBtn.type = 'button';
    addBtn.onclick = () => callbacks.onCreateTrack?.();
    empty.appendChild(addBtn);
    box.appendChild(empty);
    targetEl.appendChild(box);
    return box;
  }

  const snap = player
    ? player.snapshot()
    : { playing: false, currentTimeMs: 0, durationMs: track.duration_ms || 0, speed: 1, activeStepIdx: null };
  const controls = mk(doc, 'div', 'tk-tl-row');
  controls.appendChild(mk(doc, 'strong', 'tk-tl-name', track.name));

  const playBtn = mk(doc, 'button', 'btn-tiny', snap.playing ? '⏸ Pause' : '▶ Play');
  playBtn.type = 'button';
  playBtn.onclick = () => {
    player?.toggle();
    callbacks.onTogglePlay?.();
  };
  controls.appendChild(playBtn);

  const speedSel = mk(doc, 'select', 'tk-stage2-select');
  speedSel.setAttribute('aria-label', 'Playback speed');
  for (const s of PLAYBACK_SPEEDS) {
    const opt = mk(doc, 'option', '', `${s}×`);
    opt.value = String(s);
    speedSel.appendChild(opt);
  }
  speedSel.value = String(snap.speed || 1);
  speedSel.onchange = () => player?.setSpeed(Number(speedSel.value));
  controls.appendChild(speedSel);

  const scrubber = mk(doc, 'input', 'tk-tl-scrubber');
  scrubber.type = 'range';
  scrubber.min = '0';
  scrubber.max = String(Math.max(100, snap.durationMs || 1000));
  scrubber.value = String(Math.round(snap.currentTimeMs || 0));
  scrubber.setAttribute('aria-label', 'Timeline scrubber');
  scrubber.oninput = () => player?.seek(Number(scrubber.value));
  controls.appendChild(scrubber);

  controls.appendChild(
    mk(doc, 'span', 'tk-tl-timecode', `${formatTimecode(snap.currentTimeMs)} / ${formatTimecode(snap.durationMs)}`),
  );

  if (track.audio_node_id) {
    controls.appendChild(mk(doc, 'span', 'badge', `🔊 ${track.audio_node_id}`));
  }

  const recordBtn = mk(doc, 'button', 'btn-tiny', '● Record Step');
  recordBtn.type = 'button';
  recordBtn.onclick = () => callbacks.onRecordStep?.(track);
  controls.appendChild(recordBtn);

  const editBtn = mk(doc, 'button', `btn-tiny${drawerOpen ? ' active' : ''}`, 'Edit Cues');
  editBtn.type = 'button';
  editBtn.onclick = () => callbacks.onToggleDrawer?.();
  controls.appendChild(editBtn);

  box.appendChild(controls);
  box.appendChild(
    renderStepTabs(doc, cues, snap.activeStepIdx, (idx) => {
      player?.goToStep(idx);
      callbacks.onSelectStep?.(idx);
    }),
  );

  if (transcriptSegments.length > 0) {
    box.appendChild(
      renderTranscriptRail(doc, transcriptSegments, snap.currentTimeMs, (ms) => {
        player?.seek(ms);
        callbacks.onSeek?.(ms);
      }),
    );
  }
  if (drawerOpen) {
    box.appendChild(renderEditCuesDrawer(doc, { cues, callbacks }));
  }

  targetEl.appendChild(box);
  return box;
}
