INSERT INTO view_types (key, title, builtin) VALUES
    ('channels', 'Channels', true)
ON CONFLICT (key) DO UPDATE SET title = EXCLUDED.title, builtin = EXCLUDED.builtin;
