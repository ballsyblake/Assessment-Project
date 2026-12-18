// Loads the assessment frameworks (items, criteria, bands, thresholds, rules) from JSON files,
// one per tier, so the platform code carries no FQ-specific content.
// FRAMEWORK_FILE / FRAMEWORK_FILE_T2 point at frameworks kept outside the repository.
//
// Requirement ids: Tier 1 items keep their own codes (P1, D8, T01...). Items of other tiers are
// stored as "T<tier>.<code>" (for example T2.P1) because both tiers share one requirements table.
// Show people the code, never the stored id: codeOf(id).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '..', 'data', 'frameworks');
export const FRAMEWORK_FILES = {
  1: process.env.FRAMEWORK_FILE ?? path.join(dir, 'fq-tier1-2027.json'),
  2: process.env.FRAMEWORK_FILE_T2 ?? path.join(dir, 'fq-tier2-2027.json'),
};
export const frameworks = Object.fromEntries(Object.entries(FRAMEWORK_FILES)
  .filter(([, f]) => fs.existsSync(f))
  .map(([t, f]) => [Number(t), JSON.parse(fs.readFileSync(f, 'utf8'))]));
export const TIERS = Object.keys(frameworks).map(Number);
// Tier 1 is the default: it defines the shared phases and labels.
export const framework = frameworks[1];
export const frameworkFor = (tier) => frameworks[Number(tier) || 1] ?? framework;

export const reqId = (tier, code) => (Number(tier) === 1 ? code : `T${tier}.${code}`);
export const codeOf = (id) => String(id ?? '').replace(/^T\d+\./, '');
export const tierOfReq = (id) => Number(String(id ?? '').match(/^T(\d+)\./)?.[1] ?? 1);

export const SECTIONS = framework.phases.map((p) => ({ id: p.id, label: p.label }));
export const sectionLabel = (id) => (id === 'overall' ? 'Overall' : SECTIONS.find((s) => s.id === id)?.label ?? id);
export const REGIONS = ['SEQ', 'Regional'];

const OTHER_POSITIONS = ['Head Coach', 'Goalkeeping Coach', 'Assistant Coach'];
const rolesOf = (fw) => fw.staffScoring?.roles ?? [];
export const staffPositions = (tier) => [...rolesOf(frameworkFor(tier)).map((r) => r.position), ...OTHER_POSITIONS];
export const staffTeams = (tier) => ['', ...(frameworkFor(tier).staffScoring?.teams ?? [])];
// The specialist role whose category the assessor chooses (Tier 1: sports science), if any.
export const ssRole = (tier) => rolesOf(frameworkFor(tier)).find((r) => r.kind === 'ss')?.position ?? null;
export const ssItemFor = (tier) => {
  const r = rolesOf(frameworkFor(tier)).find((x) => x.kind === 'ss');
  return r ? reqId(tier, r.item) : null;
};
// Kept for existing imports (Tier 1 lists).
export const STAFF_POSITIONS = staffPositions(1);
export const STAFF_TEAMS = staffTeams(1);
// Qualification choices offered to clubs, grouped as in FQ's lookup tables (shared by both tiers).
export const QUALIFICATION_GROUPS = (() => {
  const sc = framework.staffScoring;
  if (!sc) return [];
  const coach = sc.coachTable.map((t) => t.qualification);
  return [
    ['Coaching qualifications', coach],
    ['Technical Director only', sc.tdTable.map((t) => t.qualification).filter((q) => !coach.includes(q))],
  ];
})();
export const QUAL_YEARS = framework.staffScoring?.experienceTable.map((t) => t.years.replace(/\s+/g, ' ')) ?? [];

export function catalogRows() {
  let sort = 0;
  return TIERS.flatMap((tier) => frameworks[tier].items.map((it) => ({
    id: reqId(tier, it.id), code: it.id, tier, section: it.section, grp: it.group, name: it.name, kind: it.kind, type: it.type,
    assessors: it.assessors, evidence: it.evidence, max_score: it.maxScore, weight: it.weight,
    guidance: it.guidance, n_criteria: it.criteria?.length ?? 0, unit: it.unit ?? null,
    mandatory: Boolean(it.mandatory), optional: Boolean(it.optional),
    only_shields: it.onlyShields ?? null, except_shields: it.exceptShields ?? null, sort: sort++,
    descriptor: it.descriptor, criteria: it.criteria ?? [], bands: it.bands ?? null,
  })));
}

// UI mirror of the database function item_applies(): the database is authoritative.
// `hidden` marks items of another tier: they are not part of this club's assessment at all.
export function applicable(req, club, item) {
  if (Number(req.tier ?? tierOfReq(req.id)) !== Number(club.tier ?? 1)) return { applies: false, hidden: true, why: 'Not part of this tier' };
  if (item?.exempt) return { applies: false, exempt: true, why: `Exempt${item.exempt_reason ? `: ${item.exempt_reason}` : ''}` };
  if (req.only_shields && !req.only_shields.includes(club.current_shield)) return { applies: false, why: `Only ${req.only_shields.join('/')} clubs are assessed on this item` };
  if (req.except_shields && req.except_shields.includes(club.current_shield)) return { applies: false, why: `${req.except_shields.join('/')} clubs are not assessed on this item` };
  const pp = frameworkFor(club.tier).partialPlanning;
  if (req.optional && pp?.pools.includes(club.pool) && item && !item.selected) {
    return { applies: false, carry: true, why: 'Not assessed this cycle (previous score carried forward)' };
  }
  return { applies: true };
}
