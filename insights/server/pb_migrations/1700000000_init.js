/// <reference path="../pb_data/types.d.ts" />
// Creates the two collections the app needs.
//   staff        - people who log in: enumerators collect, admins see the results.
//   submissions  - one record per interview, sent from the phones.
migrate((app) => {
  const staff = new Collection({
    type: "auth",
    name: "staff",
    // Anyone signed in can read their own profile only. Only superusers create or change staff.
    listRule: "id = @request.auth.id",
    viewRule: "id = @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "code", required: true, min: 3, max: 32, pattern: "^[A-Za-z0-9_-]+$", presentable: true },
      { type: "text", name: "name", required: true, max: 80 },
      { type: "select", name: "role", required: true, maxSelect: 1, values: ["enumerator", "admin"] },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_staff_code ON staff (code)"],
    passwordAuth: { enabled: true, identityFields: ["code"] },
    authToken: { duration: 60 * 60 * 24 * 14 }, // two weeks, long enough for fieldwork without signal
  })
  app.save(staff)
  // The email and password fields are added on first save; adjust them afterwards.
  const saved = app.findCollectionByNameOrId("staff")
  saved.fields.getByName("email").required = false
  saved.fields.getByName("password").min = 6
  app.save(saved)

  const submissions = new Collection({
    type: "base",
    name: "submissions",
    // Enumerators may send interviews in their own name and read their own; admins read everything.
    listRule: '@request.auth.role = "admin" || enumerator = @request.auth.id',
    viewRule: '@request.auth.role = "admin" || enumerator = @request.auth.id',
    createRule: '@request.auth.collectionName = "staff" && @request.body.enumerator = @request.auth.id',
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "uid", required: true, min: 8, max: 64 }, // made on the phone; stops double sending
      { type: "text", name: "survey", required: true, max: 64 },
      { type: "relation", name: "enumerator", required: true, maxSelect: 1, collectionId: saved.id, cascadeDelete: false },
      { type: "bool", name: "consent" },
      { type: "bool", name: "complete" },
      { type: "json", name: "answers", maxSize: 200000 },
      { type: "number", name: "lat" },
      { type: "number", name: "lng" },
      { type: "date", name: "started_at" },
      { type: "date", name: "finished_at" },
      { type: "text", name: "lang", max: 8 },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_submissions_uid ON submissions (uid)",
      "CREATE INDEX idx_submissions_survey ON submissions (survey)",
    ],
  })
  app.save(submissions)
}, (app) => {
  app.delete(app.findCollectionByNameOrId("submissions"))
  app.delete(app.findCollectionByNameOrId("staff"))
})
