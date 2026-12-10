-- The AknDocument staging table is retired: the act's bytes live in the lake (AknManifestation
-- + R2), its gate's verdict on the manifestation, and Ref/RuleDocument now reference Text.
DROP TABLE "AknDocument";
