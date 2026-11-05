-- The single sentence a mistake came from (split on . ! ?), never the whole
-- text. Nullable: rows logged before this migration have no context.
ALTER TABLE mistakes ADD COLUMN context TEXT;
