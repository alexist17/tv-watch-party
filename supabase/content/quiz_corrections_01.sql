-- =====================================================================
-- TV WATCH PARTY - Quiz : trois corrections du paquet 1
-- À coller dans Supabase > SQL Editor > New query, puis Run.
-- Peut être lancé plusieurs fois sans erreur.
--
-- Ne valide rien. Si tu avais déjà validé une de ces questions, elle redevient
-- "brouillon" : relis-la, puis valide-la toi-même.
-- =====================================================================

-- 1. Squid Game : orthographe du nom.
update public.quiz_questions set correct_answer = 'Hwang Dong-hyuk'
where question = 'Quel réalisateur sud-coréen a créé la série Squid Game ?'
  and correct_answer is distinct from 'Hwang Dong-hyuk';

-- 2. 2001, l'Odyssée de l'espace : explication plus simple.
update public.quiz_questions set explanation = 'Ce film de science-fiction est sorti en 1968.'
where question = 'Quel romancier a coécrit avec Stanley Kubrick le scénario de 2001, l’Odyssée de l’espace ?'
  and explanation is distinct from 'Ce film de science-fiction est sorti en 1968.';

-- 3. Kaamelott : le nombre d'épisodes est retiré, car il reste à confirmer.
update public.quiz_questions set explanation = 'Alexandre Astier est l’un des créateurs de la série.'
where question = 'Sur quelle chaîne la série Kaamelott a-t-elle été diffusée de 2005 à 2009 ?'
  and explanation is distinct from 'Alexandre Astier est l’un des créateurs de la série.';

-- Vérification. Attendu : trois lignes, avec les nouveaux textes.
select question, correct_answer, explanation, status, source_url from public.quiz_questions
where question like '%Squid Game%' or question like '%Stanley Kubrick%' or question like '%Kaamelott%'
order by question;
