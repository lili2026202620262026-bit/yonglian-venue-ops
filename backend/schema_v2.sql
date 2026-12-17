-- 只在从 v1 升级或首次建库时执行。原表与业务编号全部保留。
ALTER TABLE users ADD COLUMN job_role TEXT CHECK(job_role IN ('staff', 'admin', 'tech'));
ALTER TABLE repairs ADD COLUMN category TEXT;
CREATE TABLE worker_skills (
    worker_id INTEGER NOT NULL REFERENCES workers,
    skill TEXT NOT NULL,
    PRIMARY KEY (worker_id, skill)
);
CREATE TABLE photos (
    id INTEGER PRIMARY KEY,
    jpeg BLOB NOT NULL CHECK(length(jpeg) BETWEEN 1 AND 1048576)
);
CREATE TABLE batches (
    id INTEGER PRIMARY KEY,
    movement_id INTEGER NOT NULL UNIQUE REFERENCES movements,
    material_id INTEGER NOT NULL REFERENCES materials,
    qty INTEGER NOT NULL CHECK(qty > 0),
    remaining INTEGER NOT NULL CHECK(remaining BETWEEN 0 AND qty),
    price_cents INTEGER NOT NULL CHECK(price_cents >= 0),
    photo_id INTEGER REFERENCES photos,
    created_at TEXT NOT NULL
);
CREATE INDEX batch_order ON batches(material_id,created_at,id);
CREATE TABLE allocations (
    movement_id INTEGER NOT NULL REFERENCES movements,
    batch_id INTEGER NOT NULL REFERENCES batches,
    qty INTEGER NOT NULL CHECK(qty > 0),
    PRIMARY KEY(movement_id,batch_id)
);
CREATE TABLE tickets (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    location TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    photo_id INTEGER REFERENCES photos,
    reporter_id INTEGER NOT NULL REFERENCES users,
    owner_id INTEGER NOT NULL REFERENCES users,
    status TEXT NOT NULL CHECK(status IN ('reported','dispatched','accepted','onsite','completed','closed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    stage_at TEXT NOT NULL,
    external_no TEXT UNIQUE,
    worker_id INTEGER REFERENCES workers,
    plan TEXT,
    scheduled_at TEXT,
    arrived_at TEXT,
    completed_at TEXT,
    done_photo_id INTEGER REFERENCES photos,
    cost_cents INTEGER,
    repair_id INTEGER UNIQUE REFERENCES repairs,
    finance_note TEXT,
    closed_at TEXT,
    legacy_feedback INTEGER UNIQUE REFERENCES feedback
);
CREATE TABLE ticket_events (
    id INTEGER PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES tickets,
    action TEXT NOT NULL CHECK(action IN ('report','dispatch','accept','arrive','complete','settle','follow')),
    note TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL
);
CREATE INDEX ticket_events_order ON ticket_events(ticket_id,created_at,id);
