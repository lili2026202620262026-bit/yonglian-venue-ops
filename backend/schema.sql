-- 登录账号与业务人员共用档案，只有开放登录的人员设置口令。
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE,
    name TEXT NOT NULL,
    department TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('staff', 'admin')),
    password_hash TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users,
    client TEXT NOT NULL CHECK(client IN ('mobile', 'web')),
    expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS materials (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL,
    unit TEXT NOT NULL,
    stock INTEGER NOT NULL CHECK(stock >= 0),
    threshold INTEGER NOT NULL CHECK(threshold >= 0)
);
CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users,
    purpose TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    created_at TEXT NOT NULL,
    decided_at TEXT,
    decided_by INTEGER REFERENCES users,
    comment TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS request_items (
    request_id INTEGER NOT NULL REFERENCES requests,
    material_id INTEGER NOT NULL REFERENCES materials,
    qty INTEGER NOT NULL CHECK(qty > 0),
    PRIMARY KEY(request_id, material_id)
);
CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY,
    material_id INTEGER NOT NULL REFERENCES materials,
    delta INTEGER NOT NULL CHECK(delta <> 0),
    note TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users,
    request_id INTEGER REFERENCES requests,
    created_at TEXT NOT NULL,
    UNIQUE(request_id, material_id)
);
CREATE TABLE IF NOT EXISTS workers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    phone TEXT NOT NULL,
    note TEXT NOT NULL,
    UNIQUE(name, phone)
);
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY,
    content TEXT NOT NULL,
    location TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'closed')),
    result TEXT NOT NULL DEFAULT '',
    closed_at TEXT,
    closed_by INTEGER REFERENCES users
);
CREATE TABLE IF NOT EXISTS repairs (
    id INTEGER PRIMARY KEY,
    worker_id INTEGER NOT NULL REFERENCES workers,
    title TEXT NOT NULL,
    location TEXT NOT NULL,
    date TEXT NOT NULL,
    cost_cents INTEGER NOT NULL CHECK(cost_cents >= 0),
    note TEXT NOT NULL,
    feedback_id INTEGER UNIQUE REFERENCES feedback,
    user_id INTEGER NOT NULL REFERENCES users
);
CREATE TABLE IF NOT EXISTS shows (
    id INTEGER PRIMARY KEY,
    team TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    venue TEXT NOT NULL,
    date TEXT NOT NULL,
    service TEXT NOT NULL,
    fee_cents INTEGER NOT NULL CHECK(fee_cents >= 0),
    user_id INTEGER NOT NULL REFERENCES users
);
-- 评价归属具体工单或演出场次，同一人每次只能评一次。
CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users,
    repair_id INTEGER REFERENCES repairs,
    show_id INTEGER REFERENCES shows,
    overall INTEGER NOT NULL CHECK(overall BETWEEN 1 AND 5),
    score2 INTEGER NOT NULL CHECK(score2 BETWEEN 1 AND 5),
    score3 INTEGER NOT NULL CHECK(score3 BETWEEN 1 AND 5),
    score4 INTEGER NOT NULL CHECK(score4 BETWEEN 1 AND 5),
    comment TEXT NOT NULL,
    created_at TEXT NOT NULL,
    CHECK((repair_id IS NULL) <> (show_id IS NULL)),
    UNIQUE(user_id, repair_id),
    UNIQUE(user_id, show_id)
);
