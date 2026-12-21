// Numbered database changes. Never edit one that has shipped: add a new one instead.
import type { Client } from "@libsql/client";

export type Migration = { id: number; name: string; sql: string[] };

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: "initial tables",
    sql: [
      `CREATE TABLE forms (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('interviewer', 'self')),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE TABLE form_versions (
        form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        definition TEXT NOT NULL CHECK (json_valid(definition)),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        PRIMARY KEY (form_id, version)
      )`,
      `CREATE TABLE enumerators (
        id TEXT PRIMARY KEY,
        form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE TABLE responses (
        uid TEXT PRIMARY KEY,
        form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        lang TEXT NOT NULL DEFAULT 'en',
        enumerator_id TEXT REFERENCES enumerators(id) ON DELETE SET NULL,
        started_at TEXT,
        finished_at TEXT,
        complete INTEGER NOT NULL DEFAULT 0,
        consent INTEGER NOT NULL DEFAULT 0,
        lat REAL,
        lng REAL,
        answers TEXT NOT NULL CHECK (json_valid(answers)),
        is_test INTEGER NOT NULL DEFAULT 0,
        received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE INDEX idx_responses_form ON responses (form_id, is_test, received_at)`,
      `CREATE TABLE login_attempts (
        key TEXT NOT NULL,
        at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE INDEX idx_login_attempts ON login_attempts (key, at)`,
      `CREATE TABLE app_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL,
        message TEXT NOT NULL,
        detail TEXT,
        at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    ],
  },
  {
    id: 2,
    name: "team members in the database",
    sql: [
      `CREATE TABLE team_users (
        email TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
        hash TEXT NOT NULL,
        must_reset INTEGER NOT NULL DEFAULT 1,
        pw_version INTEGER NOT NULL DEFAULT 1,
        disabled INTEGER NOT NULL DEFAULT 0,
        env_fingerprint TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    ],
  },
  {
    id: 3,
    name: "rate limiting for public forms",
    sql: [
      `CREATE TABLE rate_events (
        key TEXT NOT NULL,
        at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE INDEX idx_rate_events ON rate_events (key, at)`,
    ],
  },
  {
    id: 4,
    name: "per-form settings such as sample targets",
    sql: [
      `CREATE TABLE form_settings (
        form_id TEXT PRIMARY KEY REFERENCES forms(id) ON DELETE CASCADE,
        targets TEXT CHECK (targets IS NULL OR json_valid(targets)),
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    ],
  },
  {
    id: 5,
    name: "saved models per form, and a cache of AI analysis replies",
    sql: [
      `ALTER TABLE form_settings ADD COLUMN models TEXT CHECK (models IS NULL OR json_valid(models))`,
      `CREATE TABLE ai_cache (
        key TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        result TEXT NOT NULL CHECK (json_valid(result)),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    ],
  },
  {
    id: 6,
    name: "meaning-based search: one row per searchable text, with its embedding",
    sql: [
      // text is what results show; body is what is embedded and word-matched (a question plus its answers).
      // hash covers body, sub, test and the model, so changed texts or a new model are embedded again.
      `CREATE TABLE search_index (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('form', 'question', 'answer')),
        form_id TEXT NOT NULL,
        text TEXT NOT NULL,
        body TEXT NOT NULL,
        sub TEXT,
        test INTEGER NOT NULL DEFAULT 0,
        hash TEXT NOT NULL,
        emb F32_BLOB(384) NOT NULL
      )`,
      `CREATE INDEX idx_search_kind ON search_index (kind, form_id)`,
    ],
  },
  {
    id: 7,
    name: "closing live forms (now or at a set time), and AI summaries tied to their form so deleting the form removes them",
    sql: [
      `ALTER TABLE forms ADD COLUMN closed_at TEXT`,
      `ALTER TABLE forms ADD COLUMN closes_at TEXT`,
      `ALTER TABLE ai_cache ADD COLUMN form_id TEXT`,
    ],
  },
  {
    id: 8,
    name: "analysis values a form's team can change (significance levels, effect-size cut-offs, minimum respondents)",
    sql: [
      `ALTER TABLE form_settings ADD COLUMN analysis TEXT CHECK (analysis IS NULL OR json_valid(analysis))`,
    ],
  },
  {
    id: 9,
    name: "organisation settings, such as the privacy notice and how long answers are kept",
    sql: [
      `CREATE TABLE app_settings (
        key TEXT PRIMARY KEY,
        value TEXT CHECK (value IS NULL OR json_valid(value)),
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
    ],
  },
  {
    id: 10,
    name: "tracked share links, forms filled by respondents and enumerators, and where answers were sent from",
    sql: [
      // A form set to "both" keeps mode 'interviewer' (enumerator codes work as before) with self_link = 1,
      // which also lets anyone with the link fill it in.
      `ALTER TABLE forms ADD COLUMN self_link INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE forms ADD COLUMN opens INTEGER NOT NULL DEFAULT 0`,
      `CREATE TABLE share_links (
        id TEXT PRIMARY KEY,
        form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        opens INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE INDEX idx_share_links_form ON share_links (form_id)`,
      `ALTER TABLE responses ADD COLUMN link_id TEXT`,
      `ALTER TABLE responses ADD COLUMN filled_by TEXT CHECK (filled_by IS NULL OR filled_by IN ('respondent', 'enumerator'))`,
      `ALTER TABLE responses ADD COLUMN geo_source TEXT CHECK (geo_source IS NULL OR geo_source IN ('device', 'network'))`,
      `ALTER TABLE responses ADD COLUMN country TEXT`,
      `ALTER TABLE responses ADD COLUMN region TEXT`,
      `ALTER TABLE responses ADD COLUMN city TEXT`,
    ],
  },
  {
    id: 11,
    name: "enumerators as a team list, each with one code for every form they're assigned to, and personal share links",
    sql: [
      // A person on the field team. Their rows in "enumerators" are now their assignments to forms (answers
      // still point at those rows, so past answers keep their names). Rows from before this have no person
      // and keep their own form-only code until they are moved to the team list.
      `CREATE TABLE enumerator_people (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `ALTER TABLE enumerators ADD COLUMN person_id TEXT`,
      `CREATE INDEX idx_enumerators_person ON enumerators (person_id)`,
      // Who a personal share link belongs to: "member:<email>", "enumerator:<person id>" or "code:<enumerator row id>".
      `ALTER TABLE share_links ADD COLUMN sharer TEXT`,
      `CREATE UNIQUE INDEX idx_share_links_sharer ON share_links (form_id, sharer) WHERE sharer IS NOT NULL`,
    ],
  },
  {
    id: 12,
    name: "a change counter per area, so open pages refresh only what changed (live updates)",
    sql: [
      // One row per area ("responses:<form>", "forms", "enumerators", "links:<form>", "team", "settings",
      // "themes:<form>"), bumped by triggers on every write. Pages ask /api/changes every few seconds and
      // refetch only the areas whose number moved: a handful of row reads, never a scan of the answers.
      `CREATE TABLE app_changes (
        key TEXT PRIMARY KEY,
        v INTEGER NOT NULL DEFAULT 0,
        at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE TRIGGER chg_responses_insert AFTER INSERT ON responses BEGIN INSERT INTO app_changes (key, v, at) VALUES ('responses:' || NEW.form_id, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_responses_update AFTER UPDATE ON responses BEGIN INSERT INTO app_changes (key, v, at) VALUES ('responses:' || NEW.form_id, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_responses_delete AFTER DELETE ON responses BEGIN INSERT INTO app_changes (key, v, at) VALUES ('responses:' || OLD.form_id, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_forms_insert AFTER INSERT ON forms BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_forms_update AFTER UPDATE ON forms BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_forms_delete AFTER DELETE ON forms BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_form_versions_insert AFTER INSERT ON form_versions BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_form_versions_update AFTER UPDATE ON form_versions BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_form_versions_delete AFTER DELETE ON form_versions BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_form_settings_insert AFTER INSERT ON form_settings BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_form_settings_update AFTER UPDATE ON form_settings BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_form_settings_delete AFTER DELETE ON form_settings BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enumerators_insert AFTER INSERT ON enumerators BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enumerators', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enumerators_update AFTER UPDATE ON enumerators BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enumerators', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enumerators_delete AFTER DELETE ON enumerators BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enumerators', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enumerator_people_insert AFTER INSERT ON enumerator_people BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enumerators', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enumerator_people_update AFTER UPDATE ON enumerator_people BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enumerators', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enumerator_people_delete AFTER DELETE ON enumerator_people BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enumerators', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_share_links_insert AFTER INSERT ON share_links BEGIN INSERT INTO app_changes (key, v, at) VALUES ('links:' || NEW.form_id, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_share_links_update AFTER UPDATE ON share_links BEGIN INSERT INTO app_changes (key, v, at) VALUES ('links:' || NEW.form_id, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_share_links_delete AFTER DELETE ON share_links BEGIN INSERT INTO app_changes (key, v, at) VALUES ('links:' || OLD.form_id, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_team_users_insert AFTER INSERT ON team_users BEGIN INSERT INTO app_changes (key, v, at) VALUES ('team', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_team_users_update AFTER UPDATE ON team_users BEGIN INSERT INTO app_changes (key, v, at) VALUES ('team', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_team_users_delete AFTER DELETE ON team_users BEGIN INSERT INTO app_changes (key, v, at) VALUES ('team', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_app_settings_insert AFTER INSERT ON app_settings BEGIN INSERT INTO app_changes (key, v, at) VALUES ('settings', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_app_settings_update AFTER UPDATE ON app_settings BEGIN INSERT INTO app_changes (key, v, at) VALUES ('settings', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_app_settings_delete AFTER DELETE ON app_settings BEGIN INSERT INTO app_changes (key, v, at) VALUES ('settings', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_ai_cache_insert AFTER INSERT ON ai_cache WHEN NEW.kind = 'themes-saved' BEGIN INSERT INTO app_changes (key, v, at) VALUES ('themes:' || COALESCE(NEW.form_id, ''), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_ai_cache_update AFTER UPDATE ON ai_cache WHEN NEW.kind = 'themes-saved' BEGIN INSERT INTO app_changes (key, v, at) VALUES ('themes:' || COALESCE(NEW.form_id, ''), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_ai_cache_delete AFTER DELETE ON ai_cache WHEN OLD.kind = 'themes-saved' BEGIN INSERT INTO app_changes (key, v, at) VALUES ('themes:' || COALESCE(OLD.form_id, ''), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
    ],
  },
  {
    id: 13,
    name: "a main-link open counts under that form's links, not under every form",
    sql: [
      // Each respondent opening the main link adds one to forms.opens. Counting that under "forms" made every
      // open page refetch its form lists; it belongs with the form's links, which show the opens.
      "DROP TRIGGER chg_forms_update",
      `CREATE TRIGGER chg_forms_update AFTER UPDATE ON forms WHEN NEW.opens IS OLD.opens BEGIN INSERT INTO app_changes (key, v, at) VALUES ('forms', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_forms_opens AFTER UPDATE OF opens ON forms WHEN NEW.opens IS NOT OLD.opens BEGIN INSERT INTO app_changes (key, v, at) VALUES ('links:' || NEW.id, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
    ],
  },
  {
    id: 14,
    name: "a keyed lookup id for each enumerator code, so sign-in checks one code instead of all of them",
    sql: [
      // An HMAC of the code (see codeId in auth.ts), filled when a code is made or replaced, and for older
      // codes at their next sign-in. Rows without one are still found by trying the code against them.
      `ALTER TABLE enumerator_people ADD COLUMN code_id TEXT`,
      `CREATE INDEX idx_enumerator_people_code_id ON enumerator_people (code_id)`,
      // Older form-only codes (assignments without a person) keep their own code, so they get one too.
      `ALTER TABLE enumerators ADD COLUMN code_id TEXT`,
      `CREATE INDEX idx_enumerators_code_id ON enumerators (form_id, code_id)`,
    ],
  },
  {
    id: 15,
    name: "refusals collected before the consent fix keep no location or times",
    sql: [
      // Before migration 14's release a refusal still stored where and when it was asked. Refusals now keep only
      // what counts them; this clears the older ones the same way (only test data existed then).
      `UPDATE responses SET lat = NULL, lng = NULL, geo_source = NULL, country = NULL, region = NULL, city = NULL,
        started_at = NULL, finished_at = NULL, answers = '{}' WHERE consent = 0`,
    ],
  },
  {
    id: 16,
    name: "what each team member can do (their scopes)",
    sql: [
      // A JSON list of scope ids (shared/scopes.ts). NULL means the member defaults (forms, results,
      // enumerators: what every member could do before this), so nobody's access changes. Admins (role)
      // have every scope whatever is stored here; "team" is never stored, it comes only with the role.
      `ALTER TABLE team_users ADD COLUMN scopes TEXT CHECK (scopes IS NULL OR json_valid(scopes))`,
    ],
  },
  {
    id: 17,
    name: "enquiries from the website's contact form, with notes and a history",
    sql: [
      // One row per message sent with the contact form (POST /api/public/contact). type_id stays the kind's id
      // when its label is renamed in Web settings; type_label is the label it had when sent. Where it came from:
      // the page, the button that led to the form (via), the site before (referrer, its host only) and utm_*.
      // stage_at is when the stage last changed (retention counts "Not a fit" from then); first_reply_at is set
      // the first time it moves to Contacted or In conversation; read_at the first time someone opens it.
      `CREATE TABLE enquiries (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        name TEXT NOT NULL,
        organisation TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        type_id TEXT NOT NULL DEFAULT '',
        type_label TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL DEFAULT '',
        consent_at TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT '',
        via TEXT NOT NULL DEFAULT '',
        referrer TEXT NOT NULL DEFAULT '',
        utm_source TEXT NOT NULL DEFAULT '',
        utm_medium TEXT NOT NULL DEFAULT '',
        utm_campaign TEXT NOT NULL DEFAULT '',
        stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'contacted', 'in_conversation', 'won', 'not_a_fit')),
        stage_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        owner_email TEXT,
        follow_up_on TEXT,
        first_reply_at TEXT,
        read_at TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE INDEX idx_enquiries_created ON enquiries (created_at)`,
      `CREATE INDEX idx_enquiries_stage ON enquiries (stage, stage_at)`,
      // Notes the team writes (kind 'note') and the history of changes (kind 'event': stage, owner, follow-up),
      // in one list per enquiry. Deleting an enquiry deletes its notes (the route does it; foreign keys aren't on).
      `CREATE TABLE enquiry_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        enquiry_id TEXT NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'event')),
        author_email TEXT,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE INDEX idx_enquiry_notes_enquiry ON enquiry_notes (enquiry_id, id)`,
      // Live updates: every change to an enquiry or its notes moves the "enquiries" area (see migration 12).
      `CREATE TRIGGER chg_enquiries_insert AFTER INSERT ON enquiries BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enquiries', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enquiries_update AFTER UPDATE ON enquiries BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enquiries', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enquiries_delete AFTER DELETE ON enquiries BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enquiries', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enquiry_notes_insert AFTER INSERT ON enquiry_notes BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enquiries', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enquiry_notes_update AFTER UPDATE ON enquiry_notes BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enquiries', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
      `CREATE TRIGGER chg_enquiry_notes_delete AFTER DELETE ON enquiry_notes BEGIN INSERT INTO app_changes (key, v, at) VALUES ('enquiries', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET v = v + 1, at = excluded.at; END`,
    ],
  },
  {
    id: 18,
    name: "a daily count of contact form messages turned away as spam",
    sql: [
      // One row per day and reason (shared/enquiries.ts SPAM_REASONS): counts only, nothing about the sender.
      `CREATE TABLE contact_refusals (
        day TEXT NOT NULL,
        reason TEXT NOT NULL,
        n INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, reason)
      )`,
    ],
  },
  {
    id: 19,
    name: "search also holds the analysis: findings, saved models and AI themes",
    sql: [
      // search_index only holds copies of texts kept elsewhere, refilled by the next searches (api/_lib/search.ts),
      // and SQLite can't widen a CHECK in place: so it is made again with the new kinds. No survey data is touched.
      `DROP TABLE search_index`,
      `CREATE TABLE search_index (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('form', 'question', 'answer', 'finding', 'model', 'theme')),
        form_id TEXT NOT NULL,
        text TEXT NOT NULL,
        body TEXT NOT NULL,
        sub TEXT,
        test INTEGER NOT NULL DEFAULT 0,
        hash TEXT NOT NULL,
        emb F32_BLOB(384) NOT NULL
      )`,
      `CREATE INDEX idx_search_kind ON search_index (kind, form_id)`,
    ],
  },
];

export async function migrate(client: Client): Promise<number> {
  await client.execute(`CREATE TABLE IF NOT EXISTS _migrations (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))`);
  const done = new Set((await client.execute("SELECT id FROM _migrations")).rows.map((r) => Number(r["id"])));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    // Each migration and its record are applied together, or not at all.
    await client.batch([...m.sql, { sql: "INSERT INTO _migrations (id, name) VALUES (?, ?)", args: [m.id, m.name] }], "write");
  }
  return MIGRATIONS.length;
}
