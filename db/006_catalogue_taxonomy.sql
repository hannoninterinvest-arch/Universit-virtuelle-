CREATE TABLE IF NOT EXISTS university.catalogue_categories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(name) BETWEEN 2 AND 120), code text NOT NULL UNIQUE CHECK(length(code) BETWEEN 2 AND 40), active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS university.catalogue_branches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category_id uuid NOT NULL REFERENCES university.catalogue_categories(id), name text NOT NULL CHECK(length(name) BETWEEN 2 AND 120), code text NOT NULL CHECK(length(code) BETWEEN 2 AND 40), description text NOT NULL DEFAULT '', active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1, UNIQUE(category_id,code)
);
ALTER TABLE university.programs ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES university.catalogue_branches(id);
CREATE INDEX IF NOT EXISTS programs_branch_idx ON university.programs(branch_id);
CREATE TABLE IF NOT EXISTS university.catalogue_photos (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), program_id uuid REFERENCES university.programs(id) ON DELETE CASCADE, branch_id uuid REFERENCES university.catalogue_branches(id) ON DELETE CASCADE,
 slot smallint NOT NULL CHECK(slot IN (1,2)), mime text NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')), content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 1572864), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((program_id IS NOT NULL) <> (branch_id IS NOT NULL)), UNIQUE(program_id,slot), UNIQUE(branch_id,slot)
);
REVOKE ALL ON university.catalogue_categories,university.catalogue_branches,university.catalogue_photos FROM PUBLIC;
INSERT INTO university.catalogue_categories(code,name) VALUES ('IT','Informatique & technologies (IT)'),('BUS','Gestion & commerce'),('FIN','Finance & comptabilité'),('ENG','Ingénierie & industrie'),('LAW','Droit & sciences politiques'),('HEALTH','Santé & sciences de la vie'),('EDU','Éducation & langues'),('CREATIVE','Design & communication') ON CONFLICT(code) DO NOTHING;
INSERT INTO university.catalogue_branches(category_id,code,name)
SELECT c.id,v.code,v.name FROM (VALUES
 ('IT','CYBER','Cybersécurité'),('IT','AI','Intelligence artificielle'),('IT','DEV','Développement logiciel & web'),('IT','DATA','Data science & Big Data'),('IT','CLOUD','Cloud & réseaux'),('IT','SYS','Systèmes d’information'),
 ('BUS','MGT','Management'),('BUS','MKT','Marketing digital'),('BUS','TRADE','Commerce international'),('BUS','HR','Ressources humaines'),('BUS','ENT','Entrepreneuriat'),
 ('FIN','ACC','Comptabilité & audit'),('FIN','BANK','Banque & finance'),('FIN','FINTECH','FinTech'),
 ('ENG','ENERGY','Énergies renouvelables'),('ENG','AUTO','Automatisation & robotique'),('ENG','IND','Génie industriel'),
 ('LAW','BUSLAW','Droit des affaires'),('LAW','IR','Relations internationales'),
 ('HEALTH','PUBLIC','Santé publique'),('HEALTH','BIOTECH','Biotechnologies'),
 ('EDU','PED','Sciences de l’éducation'),('EDU','LANG','Langues étrangères'),
 ('CREATIVE','DESIGN','Design graphique & UX/UI'),('CREATIVE','MEDIA','Communication & médias')
) v(category,code,name) JOIN university.catalogue_categories c ON c.code=v.category WHERE NOT EXISTS (SELECT 1 FROM university.catalogue_branches b JOIN university.catalogue_categories target ON target.id=b.category_id WHERE b.code=v.code AND ((v.category='BUS' AND v.code IN ('MKT','TRADE') AND target.code='MKT') OR (v.category='ENG' AND v.code='ENERGY' AND target.code='ENERGY') OR (v.category='EDU' AND v.code='LANG' AND target.code='LANG'))) ON CONFLICT(category_id,code) DO NOTHING;
