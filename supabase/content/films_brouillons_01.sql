-- =====================================================================
-- TV WATCH PARTY - Films à relire (paquet 1 : 38 films)
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- À lancer APRÈS le fichier 10_frise.sql. Relancé, il n'ajoute rien en double.
--
-- Ils servent à La Frise (16 films validés au minimum) et à « Lequel d'abord ? »
-- (20 au minimum). L'entraînement en demande une douzaine de plus : l'idéal
-- est de valider toute la liste.
--
-- Tous arrivent en "brouillon". Pour chaque film, dans Table Editor > arena_films :
--   1. ouvre le lien de la colonne source_url ;
--   2. vérifie le titre et l'année de sortie (première sortie en salles) ;
--   3. si tout est juste, écris validée (avec l'accent) dans la colonne status.
-- =====================================================================

insert into public.arena_films (title, release_year, source_url) values
('Autant en emporte le vent', 1939, 'https://fr.wikipedia.org/wiki/Autant_en_emporte_le_vent_(film)'),
('Citizen Kane', 1941, 'https://fr.wikipedia.org/wiki/Citizen_Kane'),
('Chantons sous la pluie', 1952, 'https://fr.wikipedia.org/wiki/Chantons_sous_la_pluie'),
('Certains l’aiment chaud', 1959, 'https://fr.wikipedia.org/wiki/Certains_l%27aiment_chaud'),
('Mary Poppins', 1964, 'https://fr.wikipedia.org/wiki/Mary_Poppins_(film)'),
('La Grande Vadrouille', 1966, 'https://fr.wikipedia.org/wiki/La_Grande_Vadrouille'),
('Le Parrain', 1972, 'https://fr.wikipedia.org/wiki/Le_Parrain_(film)'),
('L’Exorciste', 1973, 'https://fr.wikipedia.org/wiki/L%27Exorciste_(film)'),
('Rocky', 1976, 'https://fr.wikipedia.org/wiki/Rocky_(film)'),
('Star Wars, épisode IV : Un nouvel espoir', 1977, 'https://fr.wikipedia.org/wiki/Star_Wars,_%C3%A9pisode_IV_:_Un_nouvel_espoir'),
('Grease', 1978, 'https://fr.wikipedia.org/wiki/Grease_(film)'),
('Alien, le huitième passager', 1979, 'https://fr.wikipedia.org/wiki/Alien_(film)'),
('Shining', 1980, 'https://fr.wikipedia.org/wiki/Shining_(film)'),
('Les Aventuriers de l’arche perdue', 1981, 'https://fr.wikipedia.org/wiki/Les_Aventuriers_de_l%27arche_perdue'),
('E.T., l’extra-terrestre', 1982, 'https://fr.wikipedia.org/wiki/E.T.,_l%27extra-terrestre'),
('SOS Fantômes', 1984, 'https://fr.wikipedia.org/wiki/SOS_Fant%C3%B4mes'),
('Retour vers le futur', 1985, 'https://fr.wikipedia.org/wiki/Retour_vers_le_futur'),
('Top Gun', 1986, 'https://fr.wikipedia.org/wiki/Top_Gun_(film)'),
('Le Grand Bleu', 1988, 'https://fr.wikipedia.org/wiki/Le_Grand_Bleu'),
('Edward aux mains d’argent', 1990, 'https://fr.wikipedia.org/wiki/Edward_aux_mains_d%27argent'),
('Le Silence des agneaux', 1991, 'https://fr.wikipedia.org/wiki/Le_Silence_des_agneaux_(film)'),
('Jurassic Park', 1993, 'https://fr.wikipedia.org/wiki/Jurassic_Park'),
('Le Cinquième Élément', 1997, 'https://fr.wikipedia.org/wiki/Le_Cinqui%C3%A8me_%C3%89l%C3%A9ment'),
('Matrix', 1999, 'https://fr.wikipedia.org/wiki/Matrix_(film)'),
('Gladiator', 2000, 'https://fr.wikipedia.org/wiki/Gladiator_(film,_2000)'),
('Shrek', 2001, 'https://fr.wikipedia.org/wiki/Shrek_(film)'),
('Ratatouille', 2007, 'https://fr.wikipedia.org/wiki/Ratatouille_(film)'),
('WALL-E', 2008, 'https://fr.wikipedia.org/wiki/WALL-E'),
('Avatar', 2009, 'https://fr.wikipedia.org/wiki/Avatar_(film,_2009)'),
('Inception', 2010, 'https://fr.wikipedia.org/wiki/Inception'),
('Gravity', 2013, 'https://fr.wikipedia.org/wiki/Gravity_(film)'),
('Interstellar', 2014, 'https://fr.wikipedia.org/wiki/Interstellar'),
('Vice-versa', 2015, 'https://fr.wikipedia.org/wiki/Vice-versa_(film,_2015)'),
('La La Land', 2016, 'https://fr.wikipedia.org/wiki/La_La_Land'),
('Coco', 2017, 'https://fr.wikipedia.org/wiki/Coco_(film,_2017)'),
('Joker', 2019, 'https://fr.wikipedia.org/wiki/Joker_(film,_2019)'),
('Barbie', 2023, 'https://fr.wikipedia.org/wiki/Barbie_(film)'),
('Oppenheimer', 2023, 'https://fr.wikipedia.org/wiki/Oppenheimer_(film)')
on conflict do nothing;

-- Vérification. Attendu la première fois : 38 brouillons, 0 validé.
select count(*) filter (where status = 'brouillon') as brouillons,
       count(*) filter (where status = 'validée')   as valides,
       count(*) filter (where status = 'retirée')   as retires
from public.arena_films;
