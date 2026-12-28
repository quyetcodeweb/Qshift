-- A shared note belongs to one published assignment, including reserve slots.
ALTER TABLE schedules ADD COLUMN card_note varchar(2000);
