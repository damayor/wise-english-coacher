-- The single sentence a mistake came from (split on . ! ?), never the whole
-- paragraph. Nullable: rows logged before this migration have no context.
ALTER TABLE mistakes_de ADD COLUMN context TEXT;
