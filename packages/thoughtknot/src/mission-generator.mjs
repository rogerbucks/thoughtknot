// Deterministic AI Mission Generator helper:
// Reads ONLY verified ("official") research items + open high-priority questions for a topic,
// and drafts a linked Mission bundle (goals, outcomes, risks, derived_from relations).
// Security/Trust invariant: every drafted record is ALWAYS stamped trust_status = "not checked".

import { buildSpawnedRecord } from './publisher.mjs';
import { Refusal } from './schema.mjs';

function slugId(prefix, seed, idx) {
  const clean = String(seed || idx)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${prefix}-${clean || idx}-${idx}`;
}

/**
 * Drafts a Mission bundle from official research findings and unanswered high-priority questions.
 * Ignores unverified ("not checked") items so guesses never seed a Mission plan.
 */
export function draftMissionFromResearch({ topic = 'workspace-main', items = [], questions = [] } = {}) {
  const officialFindings = (items || []).filter(
    (it) =>
      it && (it.trust_status === 'official' || it.status === 'official') && (!topic || !it.topic || it.topic === topic),
  );
  const openQuestions = (questions || []).filter(
    (q) => q && (!q.answer || !String(q.answer).trim()) && (!topic || !q.topic || q.topic === topic),
  );

  const goals = [];
  const risks = [];
  const relations = [];

  officialFindings.forEach((finding, i) => {
    const targetId = slugId('goal', finding.id || finding.name, i + 1);
    const { record, relation } = buildSpawnedRecord({
      sourceStore: 'items',
      sourceId: finding.id,
      targetStore: 'goals',
      targetId,
      title: finding.name || finding.title || `Goal from ${finding.id}`,
      topic,
      properties: {
        owner: '',
        source_finding: finding.id,
        rationale: finding.note || finding.summary || '',
      },
    });
    // Force trust_status strictly to "not checked" for human approval.
    record.trust_status = 'not checked';
    goals.push(record);
    relations.push(relation);
  });

  openQuestions.forEach((q, i) => {
    const targetId = slugId('risk', q.id || q.question, i + 1);
    const { record, relation } = buildSpawnedRecord({
      sourceStore: 'questions',
      sourceId: q.id,
      targetStore: 'risks',
      targetId,
      title: `Unresolved research: ${String(q.question || q.id).slice(0, 140)}`,
      topic,
      properties: {
        owner: '',
        severity: q.priority || 'medium',
        mitigation: 'Complete research loop and confirm official source.',
      },
    });
    record.trust_status = 'not checked';
    risks.push(record);
    relations.push(relation);
  });

  return {
    topic,
    sourceOfficialCount: officialFindings.length,
    sourceOpenQuestionCount: openQuestions.length,
    goals,
    risks,
    relations,
  };
}

/** Saves a draft. Its ids are always the same, so one the user deleted is met again: it and its links are left out. */
export function saveMissionDraft(store, zone, draft) {
  const isThere = (ref) => {
    const [collection, id] = String(ref).split('/');
    return !['goals', 'risks'].includes(collection) || Boolean(store.get(zone, collection, id));
  };
  for (const collection of ['goals', 'risks', 'relations']) {
    for (const record of draft[collection]) {
      if (collection === 'relations') {
        if (store.get(zone, collection, record.id) || !isThere(record.from) || !isThere(record.to)) continue;
      }
      try {
        store.save({ zone, collection, id: record.id, record, source: 'ai' });
      } catch (err) {
        if (!(err instanceof Refusal) || err.code !== 'already_exists') throw err;
      }
    }
  }
}
