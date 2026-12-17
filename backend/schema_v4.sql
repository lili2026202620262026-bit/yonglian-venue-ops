-- 会员转报与维修、财务状态相互独立。回访正文和操作人只在原有跟进流水中保存一份。
CREATE TABLE member_reports (
    ticket_id INTEGER PRIMARY KEY REFERENCES tickets,
    callback_event_id INTEGER UNIQUE REFERENCES ticket_events
);
