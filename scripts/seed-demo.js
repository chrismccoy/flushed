import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, assertConfig } from '../config/index.js';
import { openDatabase } from '../db/database.js';
import { migrate } from '../db/migrations.js';
import { createAppContext } from '../app/context.js';
import { syncEnvAdmin } from '../app/env-admin-sync.js';
import { hashPassword } from '../lib/password.js';
import { CATEGORIES, CLARITY_OPTIONS, INCONCLUSIVE } from '../domain/categories.js';
import { BLOCKS, CODE_VERSIONS, EXPLANATIONS_BLOCK, SHARED_BLOCK, codeDefault, sampleBlock } from '../domain/blocks.js';
import { buildInstructions } from '../domain/instructions.js';
import { buildAnalysisRow } from '../domain/analysis-row.js';
import { createLogger } from '../lib/logger.js';
import { MS_PER_DAY, MS_PER_HOUR } from '../lib/time.js';
import { ANALYSIS_FAILED_MESSAGE } from '../lib/errors.js';
import { DEFAULT_MODEL, OPENAI_MODELS } from '../config/models.js';
import { ADMIN, USER, isAdmin } from '../domain/roles.js';
import { CREDITS_PER_ANALYSIS, canAfford } from '../domain/credits.js';
import {
  DEMO_USERS,
  EXPLANATION_STEPS,
  LIMITING_FACTORS,
  PROMPT_STEPS,
  REVIEW_NOTES_CORRECT,
  REVIEW_NOTES_WRONG,
  describeColor,
} from './seed-demo/data.js';

const DEMO_PASSWORD = 'demo-password-2026';
const DEMO_DOMAIN = 'demo.flushed.test';
const TOTAL_RESULTS = 85;
const URINE_RESULTS = 46;
const ADMIN_RESULTS = 30;
const SPAN_DAYS = 60;
const LAST_EVENT_DAY = SPAN_DAYS - 0.5;
const ALLOW_PRODUCTION_FLAG = '--allow-production';
const FRONT_PAGE_SHARE = 0.6;
const GOOD_QUALITY_SHARE = 0.75;
const HIGH_CONFIDENCE_SHARE = 0.7;
const NO_SAMPLE_SHARE = 0.5;
const LATER_MODEL_FROM_DAY = 40;
const FAILED_JOB_DAYS = [15, 27, 41, 55];
const REVIEWED_RESULTS = 52;
const CORRECT_REVIEW_SHARE = 0.8;
const TRASHED_RESULTS = 4;
const TRASH_WINDOW_DAYS = 20;

const USER_JOIN_EVERY_DAYS = 2;
const TOP_UP_EVERY_DAYS = 20;
const FIRST_EDIT_DAY = 2;
const EDIT_DAYS = SPAN_DAYS - 6;
const EDIT_DAY_OFFSETS = Object.freeze({
  [SHARED_BLOCK]: 0,
  [sampleBlock('urine')]: 0.7,
  [sampleBlock('stool')]: 1.4,
  [EXPLANATIONS_BLOCK]: 2.1,
});
const FIRST_RESULT_DAY = 3;
const RESULT_DAYS = SPAN_DAYS - 4;
const REVIEW_DELAY_DAYS = Object.freeze({ min: 1, spread: 3, hour: 17 });
const CREDIT_REMOVAL_DAY = 33;
const EDIT_HOURS = Object.freeze({ first: 9, count: 9 });
const RESULT_HOURS = Object.freeze({ first: 8, count: 12 });

const RANDOM_SEED = 20261028;


function createRandom(seed) {
  let state = seed;
  function rand() {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const shuffle = (list) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return { rand, pick, shuffle };
}

function randomHour(random, { first, count }) {
  return first + Math.floor(random.rand() * count);
}

function categoryList(random, sampleType, n) {
  const cats = CATEGORIES[sampleType];
  return random.shuffle(Array.from({ length: n }, (_, i) => cats[i % cats.length]));
}

const LATER_MODEL = OPENAI_MODELS.find((model) => model !== DEFAULT_MODEL);

function pickConfidence(random, quality, inconclusive) {
  if (inconclusive) return 'low';
  if (quality === 'good') return random.rand() < HIGH_CONFIDENCE_SHARE ? 'high' : 'moderate';
  return random.pick(['moderate', 'low']);
}


const canPay = (person) => !person.disabled && canAfford(person.balance);

function openUnseededDatabase(config) {
  const db = openDatabase(config.databasePath);
  const hasUsers = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (hasUsers && db.prepare('SELECT 1 FROM users WHERE email LIKE ?').get(`%@${DEMO_DOMAIN}`)) {
    db.close();
    return null;
  }
  return db;
}

async function backUp(db, databasePath) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(path.dirname(databasePath), `backup-before-demo-${stamp}.sqlite`);
  await db.backup(backupPath);
  return backupPath;
}


function createStoryClock(db) {
  const start = Date.now() - SPAN_DAYS * MS_PER_DAY;
  let clock = new Date(start);
  const stampStmt = (table) => db.prepare(`UPDATE ${table} SET created_at = ? WHERE id = ?`);
  const stamps = { users: stampStmt('users'), jobs: stampStmt('jobs'), analyses: stampStmt('analyses') };
  const ledgerStmt = db.prepare('UPDATE credit_ledger SET created_at = ? WHERE id > ?');
  const lastLedgerStmt = db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM credit_ledger');
  return {
    now: () => clock,
    at(days, hours = 0) {
      clock = new Date(start + days * MS_PER_DAY + hours * MS_PER_HOUR);
      return clock;
    },
    backdate: (table, id) => stamps[table].run(clock.toISOString(), id),
    lastLedgerId: () => lastLedgerStmt.get().id,
    backdateLedgerSince: (lastId) => ledgerStmt.run(clock.toISOString(), lastId),
  };
}


function seedUsers({ ctx, admin, clock }, passwordHash) {
  return DEMO_USERS.map((spec, i) => {
    const joinDay = i * USER_JOIN_EVERY_DAYS;
    clock.at(joinDay, 9);
    const email = `${spec.name.split(' ')[0].toLowerCase()}@${DEMO_DOMAIN}`;
    const id = ctx.users.insert({ email, displayName: spec.name, passwordHash, role: USER });
    clock.backdate('users', id);
    spec.grants.forEach((n, g) => {
      clock.at(joinDay + g * TOP_UP_EVERY_DAYS, 10);
      const before = clock.lastLedgerId();
      ctx.credits.grant({ userId: id, amount: n, actorId: admin.id, note: g === 0 ? 'Welcome credits' : 'Top-up' });
      clock.backdateLedgerSince(before);
    });
    return { id, ...spec, balance: spec.grants.reduce((a, b) => a + b, 0) };
  });
}

function editDay(block, i, n) {
  return FIRST_EDIT_DAY + EDIT_DAY_OFFSETS[block] + (i * EDIT_DAYS) / n;
}


function createVersionRecorder({ ctx, admin, clock, random }) {
  const bodies = new Map(BLOCKS.map((block) => [block, new Map([[0, codeDefault(block).body]])]));
  const history = new Map(BLOCKS.map((block) => [block, []]));

  return {
    record(block, day, body, message, restoreFrom = null) {
      const at = clock.at(day, randomHour(random, EDIT_HOURS)).getTime();
      const version = restoreFrom
        ? ctx.versionsService.restore({ block, version: restoreFrom, authorId: admin.id })
        : ctx.versionsService.save({ block, body, message, authorId: admin.id });
      const blockBodies = bodies.get(block);
      blockBodies.set(version, restoreFrom ? blockBodies.get(restoreFrom) : body);
      history.get(block).push({ version, at });
      return version;
    },
    codeBody: (block) => bodies.get(block).get(0),
    effective(block, at) {
      const saved = history
        .get(block)
        .filter((h) => h.at <= at.getTime())
        .at(-1);
      return saved
        ? { ref: `admin:v${saved.version}`, body: bodies.get(block).get(saved.version) }
        : { ref: `code:${CODE_VERSIONS[block]}`, body: bodies.get(block).get(0) };
    },
  };
}

function replayPromptSteps(recorder) {
  for (const [block, steps] of Object.entries(PROMPT_STEPS)) {
    const versionOf = [];
    const rulesOf = [];
    let latest = [];
    steps.forEach((step, i) => {
      const day = editDay(block, i, steps.length);
      if (step.restore) {
        latest = [...rulesOf[step.restore - 1]];
        versionOf.push(recorder.record(block, day, null, null, versionOf[step.restore - 1]));
        rulesOf.push(latest);
        return;
      }
      const rules = [...latest];
      if (step.add) rules.push(step.add);
      if (step.edit) rules[step.edit[0]] = step.edit[1];
      if (step.drop !== undefined) rules.splice(step.drop, 1);
      const body = [recorder.codeBody(block), ...rules].join('\n\n');
      versionOf.push(recorder.record(block, day, body, step.message));
      rulesOf.push(rules);
      latest = rules;
    });
  }
}

function replayExplanationSteps(recorder) {
  function explanationsBody({ notes, items }) {
    const base = structuredClone(recorder.codeBody(EXPLANATIONS_BLOCK));
    if (notes.length) base.general_note = [base.general_note, ...notes].filter(Boolean).join(' ');
    for (const [type, category, text] of items) base[type][category] = [...base[type][category], text];
    return base;
  }

  const versionOf = [];
  const extrasOf = [];
  let latest = { notes: [], items: [] };
  EXPLANATION_STEPS.forEach((step, i) => {
    const day = editDay(EXPLANATIONS_BLOCK, i, EXPLANATION_STEPS.length);
    if (step.restore) {
      latest = structuredClone(extrasOf[step.restore - 1]);
      versionOf.push(recorder.record(EXPLANATIONS_BLOCK, day, null, null, versionOf[step.restore - 1]));
      extrasOf.push(latest);
      return;
    }
    const extras = structuredClone(latest);
    if (step.note) extras.notes.push(step.note);
    if (step.item) extras.items.push(step.item);
    versionOf.push(recorder.record(EXPLANATIONS_BLOCK, day, explanationsBody(extras), step.message));
    extrasOf.push(extras);
    latest = extras;
  });
}

function seedVersions(story) {
  const recorder = createVersionRecorder(story);
  replayPromptSteps(recorder);
  replayExplanationSteps(recorder);
  return recorder.effective;
}


function planTimeline(random) {
  const plan = [
    ...categoryList(random, 'urine', URINE_RESULTS).map((c) => ({ sampleType: 'urine', classification: c })),
    ...categoryList(random, 'stool', TOTAL_RESULTS - URINE_RESULTS).map((c) => ({
      sampleType: 'stool',
      classification: c,
    })),
  ];
  const timeline = random
    .shuffle(plan)
    .map((item, i) => ({ ...item, day: FIRST_RESULT_DAY + (i * RESULT_DAYS) / TOTAL_RESULTS }));
  const adminSlots = new Set(random.shuffle(timeline).slice(0, ADMIN_RESULTS));
  return timeline.map((item) => ({ ...item, forAdmin: adminSlots.has(item) }));
}

function chooseOwner(random, people, forAdmin) {
  if (forAdmin) return null;
  const payers = people.filter(canPay);
  return payers.length === 0 ? null : random.pick(payers);
}


function openCharge({ ctx, clock }, { owner, userId, sampleType, source }) {
  let jobId = null;
  if (source === 'queue') {
    jobId = ctx.jobs.insert({ userId, sampleType });
    clock.backdate('jobs', jobId);
  }
  let reserveEntryId = null;
  if (owner) {
    const before = clock.lastLedgerId();
    reserveEntryId = ctx.credits.reserve(userId, { jobId });
    clock.backdateLedgerSince(before);
    owner.balance -= CREDITS_PER_ANALYSIS;
  }
  if (jobId) ctx.jobs.setRunning(jobId);
  return { jobId, reserveEntryId };
}

function closeCharge(ctx, { jobId, reserveEntryId }, analysisId) {
  if (reserveEntryId) ctx.credits.attachAnalysis(reserveEntryId, analysisId);
  if (jobId) ctx.jobs.setDone(jobId, analysisId);
}

function drawResult(random, sampleType, classification) {
  const { rand, pick } = random;
  const inconclusive = classification === INCONCLUSIVE;
  const quality = inconclusive ? 'inconclusive' : rand() < GOOD_QUALITY_SHARE ? 'good' : 'limited';
  const confidence = pickConfidence(random, quality, inconclusive);
  return {
    classification,
    confidence,
    image_quality: quality,
    sample_detected: !(inconclusive && rand() < NO_SAMPLE_SHARE),
    color_description: describeColor(sampleType, classification),
    color_intensity: inconclusive ? 'unable_to_assess' : pick(['mild', 'moderate', 'moderate', 'strong']),
    clarity: inconclusive
      ? 'unable_to_assess'
      : pick(CLARITY_OPTIONS[sampleType].filter((c) => c !== 'unable_to_assess')),
    limiting_factors: quality === 'good' ? [] : [pick(LIMITING_FACTORS)],
  };
}


function seedResults({ ctx, admin, clock, random }, { people, effective }) {
  const saved = [];
  for (const { sampleType, classification, day, forAdmin } of planTimeline(random)) {
    const owner = chooseOwner(random, people, forAdmin);
    const userId = owner ? owner.id : admin.id;
    const source = random.rand() < FRONT_PAGE_SHARE ? 'front' : 'queue';
    const savedAt = clock.at(day, randomHour(random, RESULT_HOURS));

    const charge = openCharge({ ctx, clock }, { owner, userId, sampleType, source });
    const result = drawResult(random, sampleType, classification);
    const model = day < LATER_MODEL_FROM_DAY ? DEFAULT_MODEL : random.pick([DEFAULT_MODEL, LATER_MODEL]);
    const shared = effective(SHARED_BLOCK, savedAt);
    const sample = effective(sampleBlock(sampleType), savedAt);
    const explanations = effective(EXPLANATIONS_BLOCK, savedAt);
    const instructions = buildInstructions({ shared: shared.body, sample: sample.body, sampleType });
    const id = ctx.analyses.insert(
      buildAnalysisRow({
        userId,
        source,
        sampleType,
        result,
        model,
        blocks: { shared, sample, explanations },
        instructions,
      }),
    );
    clock.backdate('analyses', id);
    closeCharge(ctx, charge, id);
    saved.push({ id, userId, sampleType, classification, day });
  }
  return saved;
}

function seedFailuresAndAccountChanges({ ctx, admin, clock }, people) {
  for (const [i, day] of FAILED_JOB_DAYS.entries()) {
    const owner = people.filter(canPay)[i];
    if (!owner) continue;
    clock.at(day, 16);
    const sampleType = i % 2 ? 'stool' : 'urine';
    const jobId = ctx.jobs.insert({ userId: owner.id, sampleType });
    clock.backdate('jobs', jobId);
    const beforeReserve = clock.lastLedgerId();
    const reserveEntryId = ctx.credits.reserve(owner.id, { jobId });
    clock.backdateLedgerSince(beforeReserve);
    ctx.jobs.setRunning(jobId);
    clock.at(day, 16.05);
    ctx.jobs.setFailed(jobId, ANALYSIS_FAILED_MESSAGE);
    const beforeRefund = clock.lastLedgerId();
    ctx.credits.refund(owner.id, reserveEntryId);
    clock.backdateLedgerSince(beforeRefund);
  }
  for (const p of people) {
    if (p.remove) {
      clock.at(CREDIT_REMOVAL_DAY, 12);
      const before = clock.lastLedgerId();
      ctx.credits.remove({ userId: p.id, amount: p.remove, actorId: admin.id, note: 'Duplicate grant corrected' });
      clock.backdateLedgerSince(before);
    }
    if (p.disabled) ctx.users.setDisabled(p.id, true);
  }
}

function seedReviews({ ctx, clock, random }, saved) {
  const { rand, pick, shuffle } = random;
  const reviewable = shuffle(saved).slice(0, REVIEWED_RESULTS);
  for (const r of reviewable) {
    const reviewDay = r.day + REVIEW_DELAY_DAYS.min + rand() * REVIEW_DELAY_DAYS.spread;
    clock.at(Math.min(reviewDay + REVIEW_DELAY_DAYS.hour / 24, LAST_EVENT_DAY));
    const cats = CATEGORIES[r.sampleType];
    const correct = rand() < CORRECT_REVIEW_SHARE;
    let reference = r.classification;
    if (!correct) {
      const idx = cats.indexOf(r.classification);
      reference = cats[(idx + (rand() < 0.5 ? 1 : cats.length - 1)) % cats.length];
    }
    ctx.analyses.review(r.id, {
      reference_label: reference,
      reviewer_correct: correct,
      reviewer_note: correct ? pick(REVIEW_NOTES_CORRECT) : pick(REVIEW_NOTES_WRONG),
    });
  }
  return new Set(reviewable.map((r) => r.id));
}

function seedTrash({ ctx, admin, clock }, { saved, reviewedIds }) {
  const trashable = saved
    .filter((r) => r.userId !== admin.id && r.day > SPAN_DAYS - TRASH_WINDOW_DAYS && !reviewedIds.has(r.id))
    .slice(0, TRASHED_RESULTS);
  for (const r of trashable)
    ctx.analyses.trashOwned(r.id, r.userId, clock.at(Math.min(r.day + 1 + 20 / 24, LAST_EVENT_DAY)));
}

function seedInvites({ ctx, admin, clock }) {
  clock.at(SPAN_DAYS - 9, 10);
  const revoked = ctx.invitesService.create({ role: USER, label: 'Old link for Taylor', createdBy: admin.id });
  clock.at(SPAN_DAYS - 8, 10);
  ctx.invitesService.revoke(revoked.id);
  clock.at(SPAN_DAYS - 2, 10);
  ctx.invitesService.create({ role: USER, label: 'For Chris B.', createdBy: admin.id });
  clock.at(SPAN_DAYS - 1, 15);
  ctx.invitesService.create({ role: ADMIN, label: 'Second admin (clinic lead)', createdBy: admin.id });
}

function summary(db, adminId) {
  return db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM users WHERE email LIKE '%@${DEMO_DOMAIN}') AS users,
              (SELECT COUNT(*) FROM analyses WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@${DEMO_DOMAIN}') OR user_id = ?) AS results,
              (SELECT COUNT(*) FROM analyses WHERE reviewed_at IS NOT NULL) AS reviewed,
              (SELECT COUNT(*) FROM analyses WHERE deleted_at IS NOT NULL) AS trashed,
              (SELECT COUNT(*) FROM content_versions) AS versions,
              (SELECT COUNT(*) FROM jobs) AS jobs`,
    )
    .get(adminId);
}

export async function main(args = process.argv.slice(2)) {
  const config = loadConfig();
  if (config.isProduction && !args.includes(ALLOW_PRODUCTION_FLAG)) {
    console.error(
      `Refusing to seed demo data: NODE_ENV is production. The demo accounts share the password ${DEMO_PASSWORD}. ` +
        `Pass ${ALLOW_PRODUCTION_FLAG} to seed anyway.`,
    );
    process.exitCode = 1;
    return;
  }
  assertConfig(config);
  const db = openUnseededDatabase(config);
  if (!db) {
    console.log('Demo data already present; nothing written.');
    return;
  }
  try {
    console.log(`Backup written to ${await backUp(db, config.databasePath)}`);
    migrate(db);
    console.log('Migrations applied.');

    const clock = createStoryClock(db);
    const ctx = createAppContext({ config, db, logger: createLogger(), now: clock.now });
    const adminSync = await syncEnvAdmin(ctx);
    const admin = config.admin?.email ? ctx.users.byEmail(config.admin.email) : ctx.users.all().find(isAdmin);
    if (!admin) throw new Error('No admin account found; set ADMIN_EMAIL and ADMIN_PASSWORD in .env.');

    const story = { ctx, admin, clock, random: createRandom(RANDOM_SEED) };
    const passwordHash = await hashPassword(DEMO_PASSWORD);
    db.transaction(() => {
      if (adminSync === 'created') {
        clock.at(0);
        clock.backdate('users', admin.id);
      }
      const people = seedUsers(story, passwordHash);
      const effective = seedVersions(story);
      const saved = seedResults(story, { people, effective });
      seedFailuresAndAccountChanges(story, people);
      const reviewedIds = seedReviews(story, saved);
      seedTrash(story, { saved, reviewedIds });
      seedInvites(story);
    })();
    console.log('Demo data written:', summary(db, admin.id));
    console.log(`Demo users sign in with any <firstname>@${DEMO_DOMAIN} and password ${DEMO_PASSWORD}.`);
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
