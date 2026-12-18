// Suggested Technical Staff Qualification scores, calculated from the club's staff table
// using the lookup tables and rules in the framework file (framework.staffScoring).
// These are suggestions: assessors confirm each item, and apply the judgement rules
// (for example "Other" qualifications) themselves.
import { frameworkFor, reqId } from './catalog.js';

const cfg = (tier) => frameworkFor(tier).staffScoring;
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const r1 = (x) => Math.round(x * 10) / 10;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const isFemale = (g) => ['f', 'female'].includes(norm(g));
const ageOf = (team) => Number(String(team ?? '').match(/\d+/)?.[0] ?? 0);

function find(table, key, qual) {
  return table.find((t) => norm(t[key]) === norm(qual));
}
// Coach table: column depends on the coach's gender and the team's age.
function coachBase(row, ageForColumn) {
  const t = find(cfg().coachTable, 'qualification', row.qualification);
  if (!t) return { score: null, note: `${row.person}: qualification "${row.qualification}" not in the table, check manually` };
  const col = isFemale(row.gender) ? 'female' : ageForColumn >= cfg().u15plusFromAge ? 'u15plus' : 'u14minus';
  if (t[col] === null || t[col] === undefined) return { score: null, note: `${row.person}: "${row.qualification}" needs checking` };
  return { score: t[col], note: `${row.person}: ${row.qualification}${col === 'female' ? ' (female coach)' : ''} = ${t[col]}` };
}
function experience(row) {
  const t = find(cfg().experienceTable, 'years', row.qual_years);
  return t ? t.score : 0;
}

export function suggestStaffScores(staff, tier = 1) {
  const c = cfg(tier);
  if (!c) return {};
  const raw = {};
  const rowsFor = (pos) => staff.filter((s) => norm(s.position) === norm(pos));
  const person = (pos) => rowsFor(pos)[0];
  const set = (id, score, notes, check = false) => { raw[id] = { score: score === null ? null : r1(score), notes, check }; };

  // Leadership and specialist positions, from the tier's role list.
  const roles = c.roles ?? [];
  const role = (kind, phase) => roles.find((r) => r.kind === kind && (phase === undefined || r.phase === phase));
  const tdRole = role('td');
  const td = tdRole ? person(tdRole.position) : null;
  for (const r of roles) {
    const p = person(r.position);
    if (r.kind === 'td') {
      if (!p) { set(r.item, 0, [`No ${r.position} listed`]); continue; }
      const t = find(c.tdTable, 'qualification', p.qualification);
      set(r.item, t?.score ?? null, [t ? `${p.person}: ${p.qualification} = ${t.score}` : `${p.person}: "${p.qualification}" needs checking`], !t || t.score === null);
    } else if (r.kind === 'lead' || r.kind === 'gk') {
      if (!p) { set(r.item, 0, [`No ${r.position} listed`]); continue; }
      const b = coachBase({ ...p, gender: 'M' }, 99); // leadership roles use the U15+ column
      set(r.item, b.score, [b.note], b.score === null);
    } else if (r.kind === 'ftl') {
      if (!p) set(r.item, 0, [`No ${r.position} listed`]);
      else if (!isFemale(p.gender)) set(r.item, 0, [`${p.person}: Female Technical Lead is not female, qualification score 0`]);
      else { const b = coachBase(p, 0); set(r.item, b.score, [b.note], b.score === null); }
    } else if (r.kind === 'ss') {
      if (!p) { set(r.item, 0, [`No ${r.position} listed`]); continue; }
      // The assessor chooses the category from the certificate (not the club).
      set(r.item, null, [`${p.person}: "${p.qualification}". Assessor to choose the category from the certificate:
        ${c.sportsScienceTable.map((t) => `${t.qualification} = ${t.score}`).join(', ')}`.replace(/\s+/g, ' ')], true);
    }
  }

  // Coaching rows with automatic adjustments
  const headOf = (phase) => { const r = role('lead', phase); return r ? person(r.position) : null; };
  const heads = { youth: headOf('youth'), junior: headOf('junior') };
  const isYouth = (age) => c.youthAges.includes(age);
  const coaching = staff.filter((s) => s.team && c.teams.some((t) => norm(t) === norm(s.team)))
    .map((s, i) => ({ ...s, i, age: ageOf(s.team) }));
  const byPerson = {};
  for (const r of coaching) (byPerson[norm(r.person)] ??= []).push(r);
  const scored = new Map();
  for (const rows of Object.values(byPerson)) {
    const list = rows.map((r) => {
      const b = coachBase(r, r.age);
      return { r, score: b.score, notes: [b.note] };
    });
    const who = norm(rows[0].person);
    const adjust = (pred, label) => {
      list.filter((x) => pred(x.r) && x.score !== null).forEach((x, k) => {
        if (k === 0) { x.score = Math.max(0, x.score - 1); x.notes.push(`${label}: lowered by 1`); } else { x.score = 0; x.notes.push(`${label}: additional team scores 0`); }
      });
    };
    // One adjustment per person: the TD rule takes precedence when the TD also heads a phase.
    if (td && who === norm(td.person)) adjust(() => true, 'Technical Director coaching a team');
    else if (heads.junior && who === norm(heads.junior.person)) adjust((r) => !isYouth(r.age), 'Head of Junior Academy coaching in own phase');
    else if (heads.youth && who === norm(heads.youth.person)) adjust((r) => isYouth(r.age), 'Head of Youth Academy coaching in own phase');
    if (list.length > 2) {
      list.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(2).forEach((x) => { x.score = 0; x.notes.push('Third coaching role: removed (maximum two)'); });
    }
    for (const x of list) scored.set(x.r.i, x);
  }

  let expTotal = 0;
  const expNotes = [];
  for (const [id, teams] of Object.entries(c.ageGroups)) {
    const rows = coaching.filter((r) => teams.some((t) => norm(t) === norm(r.team))).map((r) => scored.get(r.i));
    if (!rows.length) { set(id, 0, [`No coach listed for ${teams.join(' / ')}`]); continue; }
    const needsCheck = rows.some((x) => x.score === null);
    const scores = rows.map((x) => x.score ?? 0);
    const exps = rows.map((x) => (x.score ? experience(x.r) : 0));
    set(id, avg(scores), [...rows.flatMap((x) => x.notes), ...(rows.length > 1 ? [`Average of ${rows.length} teams`] : [])], needsCheck);
    expTotal += avg(exps);
    expNotes.push(`${teams.join(' / ')}: ${r1(avg(exps))}`);
  }
  const gkRole = role('gk');
  const gk = gkRole ? person(gkRole.position) : null;
  if (gk && raw[gkRole.item]?.score) { expTotal += experience(gk); expNotes.push(`${gkRole.position}: ${experience(gk)}`); }
  set(c.experienceItem, expTotal, expNotes);

  // Full time / part time for leadership roles, each person counted once.
  const seen = new Set();
  let emp = 0;
  const empNotes = [];
  for (const role of c.leadershipRoles) {
    const p = person(role);
    if (!p || seen.has(norm(p.person))) continue;
    seen.add(norm(p.person));
    const pts = c.employmentPoints[p.employment_type] ?? 0;
    emp += pts;
    empNotes.push(`${role}: ${p.employment_type || 'not stated'} = ${pts}`);
  }
  set(c.employmentItem, emp, empNotes);
  // Keys are requirement ids (Tier 2 items are stored as T2.<code>).
  return Object.fromEntries(Object.entries(raw).map(([code, v]) => [reqId(tier, code), v]));
}

export function staffTotal(suggestions, reqs) {
  return r1(reqs.filter((q) => q.section === 'staff').reduce((s, q) => s + (suggestions[q.id]?.score ?? 0) * Number(q.weight), 0));
}
