-- 旧演出只有日期，保留空时间。新增场次必须填明开演时间。
ALTER TABLE shows ADD COLUMN start_time TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX show_slot ON shows(venue,date,start_time) WHERE start_time <> '';

-- 总表按场次保留每一版。首版唯一，每一版只能有一个后继，更正不能跨场次。
CREATE TABLE show_records (
    id INTEGER PRIMARY KEY,
    show_id INTEGER NOT NULL REFERENCES shows,
    replace_id INTEGER UNIQUE,
    service TEXT NOT NULL,
    attendance INTEGER NOT NULL CHECK(attendance BETWEEN 0 AND 99999),
    income_cents INTEGER NOT NULL CHECK(income_cents >= 0),
    one INTEGER NOT NULL CHECK(one >= 0),
    two INTEGER NOT NULL CHECK(two >= 0),
    three INTEGER NOT NULL CHECK(three >= 0),
    four INTEGER NOT NULL CHECK(four >= 0),
    five INTEGER NOT NULL CHECK(five >= 0),
    note TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users,
    created_at TEXT NOT NULL,
    CHECK(one + two + three + four + five <= attendance),
    UNIQUE(show_id,id),
    FOREIGN KEY(show_id,replace_id) REFERENCES show_records(show_id,id)
);
CREATE UNIQUE INDEX show_first_record ON show_records(show_id) WHERE replace_id IS NULL;
