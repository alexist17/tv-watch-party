-- =====================================================================
-- Parcours « Films Marvel (MCU) » : 39 films en BROUILLON.
-- À lancer APRÈS le fichier 09k_parcours.sql. Relancer ce fichier ne change
-- rien : un film déjà présent garde le statut que tu lui as donné.
--
-- Rien n'est validé ici. Pour valider un film : ouvre son lien TMDB dans
-- parcours_marvel_brouillon.md et sa source, puis, dans Table Editor >
-- journey_titles, change "status" de « brouillon » à « validée ».
-- Le Parcours apparaît dans l'app dès le premier film validé.
-- =====================================================================

insert into public.journeys (id, name, position) values ('marvel', 'Films Marvel (MCU)', 1) on conflict (id) do nothing;

insert into public.journey_titles (journey_id, position, external_id, label, source_url)
select 'marvel', position, external_id, label, source_url from (values
  (1, 'movie:1726', 'Iron Man', 'https://fr.wikipedia.org/wiki/Iron_Man_(film,_2008)'),
  (2, 'movie:1724', 'L’Incroyable Hulk', 'https://fr.wikipedia.org/wiki/L%27Incroyable_Hulk_(film)'),
  (3, 'movie:10138', 'Iron Man 2', 'https://fr.wikipedia.org/wiki/Iron_Man_2'),
  (4, 'movie:10195', 'Thor', 'https://fr.wikipedia.org/wiki/Thor_(film)'),
  (5, 'movie:1771', 'Captain America: First Avenger', 'https://fr.wikipedia.org/wiki/Captain_America:_First_Avenger'),
  (6, 'movie:24428', 'Avengers', 'https://fr.wikipedia.org/wiki/Avengers_(film)'),
  (7, 'movie:68721', 'Iron Man 3', 'https://fr.wikipedia.org/wiki/Iron_Man_3'),
  (8, 'movie:76338', 'Thor : Le Monde des ténèbres', 'https://fr.wikipedia.org/wiki/Thor_:_Le_Monde_des_t%C3%A9n%C3%A8bres'),
  (9, 'movie:100402', 'Captain America : Le Soldat de l’hiver', 'https://fr.wikipedia.org/wiki/Captain_America_:_Le_Soldat_de_l%27hiver'),
  (10, 'movie:118340', 'Les Gardiens de la Galaxie', 'https://fr.wikipedia.org/wiki/Les_Gardiens_de_la_Galaxie_(film)'),
  (11, 'movie:99861', 'Avengers : L’Ère d’Ultron', 'https://fr.wikipedia.org/wiki/Avengers_:_L%27%C3%88re_d%27Ultron'),
  (12, 'movie:102899', 'Ant-Man', 'https://fr.wikipedia.org/wiki/Ant-Man_(film)'),
  (13, 'movie:271110', 'Captain America: Civil War', 'https://fr.wikipedia.org/wiki/Captain_America:_Civil_War'),
  (14, 'movie:284052', 'Doctor Strange', 'https://fr.wikipedia.org/wiki/Doctor_Strange_(film)'),
  (15, 'movie:283995', 'Les Gardiens de la Galaxie Vol. 2', 'https://fr.wikipedia.org/wiki/Les_Gardiens_de_la_Galaxie_Vol._2'),
  (16, 'movie:315635', 'Spider-Man: Homecoming', 'https://fr.wikipedia.org/wiki/Spider-Man:_Homecoming'),
  (17, 'movie:284053', 'Thor: Ragnarok', 'https://fr.wikipedia.org/wiki/Thor:_Ragnarok'),
  (18, 'movie:284054', 'Black Panther', 'https://fr.wikipedia.org/wiki/Black_Panther_(film)'),
  (19, 'movie:299536', 'Avengers: Infinity War', 'https://fr.wikipedia.org/wiki/Avengers:_Infinity_War'),
  (20, 'movie:363088', 'Ant-Man et la Guêpe', 'https://fr.wikipedia.org/wiki/Ant-Man_et_la_Gu%C3%AApe'),
  (21, 'movie:299537', 'Captain Marvel', 'https://fr.wikipedia.org/wiki/Captain_Marvel_(film)'),
  (22, 'movie:299534', 'Avengers: Endgame', 'https://fr.wikipedia.org/wiki/Avengers:_Endgame'),
  (23, 'movie:429617', 'Spider-Man: Far From Home', 'https://fr.wikipedia.org/wiki/Spider-Man:_Far_From_Home'),
  (24, 'movie:497698', 'Black Widow', 'https://fr.wikipedia.org/wiki/Black_Widow_(film)'),
  (25, 'movie:566525', 'Shang-Chi et la Légende des Dix Anneaux', 'https://fr.wikipedia.org/wiki/Shang-Chi_et_la_L%C3%A9gende_des_Dix_Anneaux'),
  (26, 'movie:524434', 'Les Éternels', 'https://fr.wikipedia.org/wiki/Les_%C3%89ternels_(film,_2021)'),
  (27, 'movie:634649', 'Spider-Man: No Way Home', 'https://fr.wikipedia.org/wiki/Spider-Man:_No_Way_Home'),
  (28, 'movie:453395', 'Doctor Strange in the Multiverse of Madness', 'https://fr.wikipedia.org/wiki/Doctor_Strange_in_the_Multiverse_of_Madness'),
  (29, 'movie:616037', 'Thor: Love and Thunder', 'https://fr.wikipedia.org/wiki/Thor:_Love_and_Thunder'),
  (30, 'movie:505642', 'Black Panther: Wakanda Forever', 'https://fr.wikipedia.org/wiki/Black_Panther:_Wakanda_Forever'),
  (31, 'movie:640146', 'Ant-Man et la Guêpe : Quantumania', 'https://fr.wikipedia.org/wiki/Ant-Man_et_la_Gu%C3%AApe_:_Quantumania'),
  (32, 'movie:447365', 'Les Gardiens de la Galaxie Vol. 3', 'https://fr.wikipedia.org/wiki/Les_Gardiens_de_la_Galaxie_Vol._3'),
  (33, 'movie:609681', 'The Marvels', 'https://fr.wikipedia.org/wiki/The_Marvels'),
  (34, 'movie:533535', 'Deadpool & Wolverine', 'https://fr.wikipedia.org/wiki/Deadpool_et_Wolverine'),
  (35, 'movie:822119', 'Captain America: Brave New World', 'https://fr.wikipedia.org/wiki/Captain_America:_Brave_New_World'),
  (36, 'movie:986056', 'Thunderbolts*', 'https://fr.wikipedia.org/wiki/Thunderbolts*'),
  (37, 'movie:617126', 'Les 4 Fantastiques : Premiers pas', 'https://fr.wikipedia.org/wiki/Les_Quatre_Fantastiques_:_Premiers_pas'),
  (38, 'movie:969681', 'Spider-Man: Brand New Day', 'https://fr.wikipedia.org/wiki/Spider-Man:_Brand_New_Day'),
  (39, 'movie:1003596', 'Avengers: Doomsday', 'https://fr.wikipedia.org/wiki/Avengers:_Doomsday')
) as film(position, external_id, label, source_url)
on conflict (journey_id, external_id) do nothing;

-- Attendu : 39 films, tous en brouillon la première fois.
select status, count(*) from public.journey_titles where journey_id = 'marvel' group by status;
