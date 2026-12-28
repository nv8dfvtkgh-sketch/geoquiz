# Audit du 27 décembre 2026 : corrections des questions trop faciles
# (réponse dans l'énoncé, émoji ou drapeau qui souffle la réponse). Script rejouable.
import json, sys

P = 'data/games/packs.json'
d = json.load(open(P, encoding='utf-8'))
done = []

def find(sub):
    hits = [q for v in d.values() for q in v if sub in q['q']['fr']]
    if not hits:
        sys.exit(f'introuvable : {sub}')
    return hits

def L(fr, en, es):
    return {'fr': fr, 'en': en, 'es': es, 'ar': en}

def setq(sub, fr, en, es):
    for q in find(sub):
        q['q'] = L(fr, en, es)
    done.append(('énoncé', sub))

def seta(sub, i, fr, en, es):
    for q in find(sub):
        q['a'][i] = L(fr, en, es)
    done.append((f'réponse {i}', sub))

def noemoji(sub):
    n = 0
    for q in find(sub):
        if q.get('emoji'):
            del q['emoji']; n += 1
    done.append(('émoji retiré', sub))

# ── 1. La réponse (ou son mot clé) était dans l'énoncé ─────────────────────
seta("Comment s'appelle la mère de Percy ?", 0, 'Sally', 'Sally', 'Sally')
seta("Comment s'appelle la mère de Percy ?", 1, 'Annabeth', 'Annabeth', 'Annabeth')
seta("Comment s'appelle la mère de Percy ?", 2, 'Maria', 'Maria', 'Maria')
seta("Comment s'appelle la mère de Percy ?", 3, 'May', 'May', 'May')
seta('Comment Percy tue-t-il le Minotaure ?', 0, 'avec une corne arrachée au monstre', 'with a horn he tears off the monster', 'con un cuerno arrancado al monstruo')
seta('plonger la tête de Percy dans les toilettes', 0, "l'eau jaillit et la trempe", 'water bursts out and soaks her', 'el agua sale disparada y la empapa')
seta('Quels oiseaux attaquent la Colonie pendant la course de chars ?', 0, 'ceux du lac Stymphale', 'the Stymphalian ones', 'las del lago Estínfalo')
setq('Quel port, près de Tanger,', "Quel port, sur le détroit de Gibraltar, est l'un des plus grands de la Méditerranée ?", 'Which port, on the Strait of Gibraltar, is one of the largest in the Mediterranean?', '¿Qué puerto, en el estrecho de Gibraltar, es uno de los mayores del Mediterráneo?')
setq('le grand port près de Tanger', "Comment s'appelle le grand port sur le détroit de Gibraltar, l'un des plus grands d'Afrique ?", 'What is the big port on the Strait of Gibraltar, one of Africa\'s largest, called?', '¿Cómo se llama el gran puerto del estrecho de Gibraltar, uno de los mayores de África?')
setq('Dans quelle région se trouve la ville de Casablanca ?', 'Dans quelle région se trouve la ville d\'El Jadida ?', 'Which region is El Jadida in?', '¿En qué región está El Jadida?')
setq('Dans quelle région se trouve Tanger ?', 'Dans quelle région se trouve Chefchaouen ?', 'Which region is Chefchaouen in?', '¿En qué región está Chefchaouen?')
setq('Dans quelle région se trouve la ville de Laâyoune ?', 'Dans quelle région se trouve la ville de Boujdour ?', 'Which region is the city of Boujdour in?', '¿En qué región está la ciudad de Bojador?')
def drop(sub):
    find(sub)
    for k in d:
        d[k] = [q for q in d[k] if sub not in q['q']['fr']]
    done.append(('question retirée', sub))
# Le nom du pays ou de la ville est aussi celui de la réponse : questions retirées.
drop('Kenya : quel est son plus haut sommet ?')
drop('Cameroun : quel est son plus haut sommet ?')
drop("Kaboul : au bord de quel cours d'eau")
seta('Dans quel pays se court la dernière course de la saison 2026', 0, 'les Émirats arabes unis', 'the United Arab Emirates', 'Emiratos Árabes Unidos')
seta("D'où vient le nom de la Coupe Davis ?", 0, "d'un étudiant américain qui a offert le trophée", 'an American student who donated the trophy', 'de un estudiante estadounidense que donó el trofeo')
setq('Comment dit-on « égalité à 40-40 » au tennis ?', 'Comment dit-on quand le score est à 40-40 au tennis ?', 'What is a 40-40 score called in tennis?', '¿Cómo se llama el marcador 40-40 en tenis?')
setq('Quel pays africain a organisé la première Coupe du monde en Afrique', 'Quel pays a organisé la Coupe du monde de football 2010 ?', 'Which country hosted the 2010 FIFA World Cup?', '¿Qué país organizó el Mundial de fútbol de 2010?')
setq('Quelle course cycliste se déroule en Italie avec un maillot rose ?', 'Quelle course cycliste par étapes habille son leader d\'un maillot rose ?', 'Which stage race dresses its leader in a pink jersey?', '¿Qué carrera por etapas viste a su líder con un maillot rosa?')
setq('Quelle célèbre course automobile américaine se court sur 500 miles ?', 'Quelle célèbre course automobile américaine se court sur 200 tours d\'un circuit ovale ?', 'Which famous American race is run over 200 laps of an oval?', '¿Qué famosa carrera estadounidense se disputa en 200 vueltas a un óvalo?')
setq('roule seul contre le chrono ?', 'Comment appelle-t-on une étape où chaque coureur part seul, chronométré ?', 'What is a stage where each rider starts alone and is timed called?', '¿Cómo se llama una etapa en la que cada corredor sale solo y cronometrado?')
setq('Quel nouveau tour a été ajouté avant les huitièmes de finale en 2026 ?', 'Quel nouveau tour à élimination directe a été ajouté en 2026 ?', 'Which new knockout round was added in 2026?', '¿Qué nueva ronda eliminatoria se añadió en 2026?')
seta('Dans quel stade mythique s\'est joué le match d\'ouverture ?', 1, 'le stade Maracanã, à Rio', 'the Maracanã stadium, Rio', 'el estadio Maracaná, en Río')
seta('Dans quel stade mythique s\'est joué le match d\'ouverture ?', 2, 'le stade de Wembley, à Londres', 'Wembley stadium, London', 'el estadio de Wembley, en Londres')
setq('Quel est le surnom de LeBron James ?', 'Quel est le surnom de la star des Lakers née à Akron (Ohio) en 1984 ?', 'What is the nickname of the Lakers star born in Akron, Ohio, in 1984?', '¿Cuál es el apodo de la estrella de los Lakers nacida en Akron (Ohio) en 1984?')
setq('Comment appelle-t-on une passe qui permet directement de marquer ?', 'Comment appelle-t-on le geste qui offre directement un panier à un coéquipier ?', 'What is the move that directly sets up a teammate\'s basket called?', '¿Cómo se llama el gesto que da directamente una canasta a un compañero?')
seta('Combien de temps environ le sang met-il pour faire le tour du corps ?', 0, '1 minute', '1 minute', '1 minuto')
setq('les empreintes de pas de dinosaures conservées', 'Comment appelle-t-on les traces de pas de dinosaures conservées dans la roche ?', 'What are dinosaur tracks preserved in rock called?', '¿Cómo se llaman los rastros de dinosaurio conservados en la roca?')
setq('la personne qui dirige un orchestre avec une baguette', 'Comment appelle-t-on la personne qui dirige les musiciens avec une baguette ?', 'What do you call the person who leads the musicians with a baton?', '¿Cómo se llama la persona que dirige a los músicos con una batuta?')
setq('la musique classique héritée d\'Al-Andalus', 'Comment appelle-t-on au Maroc la musique savante jouée en noubas, héritée de l\'Espagne musulmane ?', 'In Morocco, what is the classical music played in noubas, inherited from Muslim Spain, called?', '¿Cómo se llama en Marruecos la música culta en noubas heredada de la España musulmana?')
setq('Quel prix littéraire, remis à Stockholm', 'Quel prix, remis à Stockholm, récompense chaque année un écrivain pour l\'ensemble de son œuvre ?', 'Which prize, awarded in Stockholm, honours a writer for their whole body of work each year?', '¿Qué premio, entregado en Estocolmo, recompensa cada año a un escritor por el conjunto de su obra?')
setq('Que voit-on parfois dans le ciel quand le soleil brille', 'Que voit-on parfois quand le soleil brille pendant qu\'il pleut ?', 'What can you sometimes see when the sun shines while it rains?', '¿Qué se ve a veces cuando brilla el sol mientras llueve?')
setq('si importantes pour les plantes à fleurs ?', 'Pourquoi les abeilles sont-elles si importantes pour de nombreuses plantes ?', 'Why are bees so important for many plants?', '¿Por qué las abejas son tan importantes para muchas plantas?')
setq('Quel accord international, signé en 2015', 'Quel texte international, signé en 2015, vise à limiter le réchauffement climatique ?', 'Which international treaty, signed in 2015, aims to limit global warming?', '¿Qué texto internacional, firmado en 2015, busca limitar el calentamiento global?')
setq('vivait dans les montagnes de l\'Atlas ?', 'Quel grand félin, disparu de la nature au XXe siècle, vivait dans les montagnes d\'Afrique du Nord ?', 'Which big cat, extinct in the wild in the 20th century, lived in the mountains of North Africa?', '¿Qué gran felino, extinto en libertad en el siglo XX, vivía en las montañas del norte de África?')
setq('Quel arbre donne le liège', 'Quel arbre est exploité pour son écorce dans la grande forêt de la Maâmora, près de Rabat ?', 'Which tree is harvested for its bark in the great Maamora forest near Rabat?', '¿Qué árbol se explota por su corteza en el gran bosque de la Mamora, cerca de Rabat?')
setq('Lequel de ces fleuves est le plus long ?', 'Lequel de ces cours d\'eau est le plus long ?', 'Which of these rivers is the longest?', '¿Cuál de estos ríos es el más largo?')
seta('Combien de temps la Lune met-elle environ', 0, 'un mois', 'a month', 'un mes')
setq('Quelle touche du clavier fait un espace entre deux mots ?', 'Quelle touche du clavier sépare deux mots ?', 'Which key on the keyboard separates two words?', '¿Qué tecla del teclado separa dos palabras?')
setq('la mémoire de travail rapide', 'Comment appelle-t-on la partie de l\'ordinateur qui garde les données en cours et s\'efface quand on l\'éteint ?', 'What is the part of a computer that holds current work and is wiped when it is switched off called?', '¿Cómo se llama la parte del ordenador que guarda los datos en uso y se borra al apagarlo?')
seta('monte-t-on à cheval pour sauter des obstacles ?', 0, "l'équitation", 'show jumping', 'la hípica')
setq('un match qui se termine sans vainqueur ?', 'Comment appelle-t-on une rencontre qui se termine sans vainqueur ?', 'What is a game that ends with no winner called?', '¿Cómo se llama un encuentro que termina sin ganador?')
setq('Quelle célèbre course auto dure 24 heures en France ?', 'Quelle célèbre course d\'endurance automobile se court chaque année dans la Sarthe ?', 'Which famous endurance car race is held every year in the Sarthe, France?', '¿Qué famosa carrera de resistencia se corre cada año en la Sarthe (Francia)?')
setq('Au golf, comment appelle-t-on un trou réussi en un seul coup ?', 'Au golf, comment appelle-t-on le fait de rentrer la balle directement depuis le départ ?', 'In golf, what is it called when the ball goes in straight from the tee?', 'En golf, ¿cómo se llama meter la bola directamente desde la salida?')
setq('En escrime, que crie-t-on pour annoncer', 'En escrime, que crie-t-on quand on a atteint l\'adversaire ?', 'In fencing, what do you call out when you have hit your opponent?', 'En esgrima, ¿qué se grita al alcanzar al adversario?')
setq('Quel tournoi de rugby oppose chaque année', 'Quelle compétition de rugby oppose chaque année l\'Angleterre, la France, l\'Irlande, l\'Italie, l\'Écosse et le pays de Galles ?', 'Which rugby competition pits England, France, Ireland, Italy, Scotland and Wales against each other every year?', '¿Qué competición de rugby enfrenta cada año a Inglaterra, Francia, Irlanda, Italia, Escocia y Gales?')
setq('Comment s\'appelle le trophée de la Coupe du monde de rugby ?', 'Comment s\'appelle la coupe remise au champion du monde de rugby ?', 'What is the cup awarded to the rugby world champion called?', '¿Cómo se llama la copa que recibe el campeón del mundo de rugby?')
setq('la remise en jeu en ligne après une sortie en touche ?', 'Comment appelle-t-on la remise en jeu en ligne quand le ballon est sorti sur le côté du terrain ?', 'What is the restart in a line when the ball has gone out over the side of the pitch called?', '¿Cómo se llama el saque en línea cuando el balón sale por el lateral?')
seta('si un service touche le filet puis tombe', 0, 'on le rejoue (« let »)', 'it is replayed (a "let")', 'se repite («let»)')

# ── 2. Émojis qui montrent la réponse ──────────────────────────────────────
for sub in [
    # Système solaire
    'Quelle planète a les plus grands anneaux ?', 'Quel est le satellite naturel de la Terre ?',
    "Quel instrument permet d'observer les planètes et les étoiles de loin ?", "Comment s'appelle notre galaxie ?",
    "même la lumière ne peut pas s'en échapper ?",
    # Corps humain
    'Quel organe pompe le sang dans tout le corps ?', 'Avec quel organe respire-t-on ?', 'Quel organe commande tout le corps ?',
    'sentir le goût des aliments ?', "Quel muscle travaille sans jamais s'arrêter ?", 'beaucoup de calcium pour des os solides ?',
    'Où se trouve le fémur ?', "Quel est l'os le plus petit du corps ?", "filtrent le sang et fabriquent l'urine ?",
    'Où se trouve la rotule ?', 'À quoi servent les cils ?',
    # Dinosaures
    'avait de tout petits bras et de très grandes dents ?', "Quel animal d'aujourd'hui descend des dinosaures ?",
    'Le vélociraptor était à peu près grand comme', 'Comment surnomme-t-on les hadrosaures',
    'le plus lourd ayant jamais existé, dépasse tous les dinosaures',
    # Sport
    "Comment surnomme-t-on l'équipe du Maroc ?", "Comment surnomme-t-on l'équipe de football du Maroc ?",
    "Comment s'appelle l'équipe de Nouvelle-Zélande ?", 'Dans quelle équipe a joué Michael Jordan ?',
    'Quelle couleur est le maillot du leader du Tour de France ?', 'De quelle couleur est le maillot du leader du Tour de France ?',
    'Quelle couleur de carton exclut', 'Dans quel sport dispute-t-on le Super Bowl ?', 'une crosse et une balle, sur gazon ou sur glace ?',
    'une batte et une balle, très populaire aux États-Unis ?', 'monte-t-on à cheval pour sauter des obstacles ?',
    "s'affronte-t-on avec un fleuret, une épée ou un sabre ?", 'Dans quel sport décerne-t-on la coupe Stanley ?',
    "appelé « l'art des huit membres » ?", 'Quel sport combine natation, vélo et course à pied ?',
    'inventé en 1891 par James Naismith', 'Que veut dire « love » au tennis ?', 'organise la Coupe du monde de rugby 2027 ?',
    # Maroc, programme
    'que veut dire « بسلامة »', 'que veut dire « مزيان »', "Comment s'appelle l'alphabet amazigh ?",
    'Sur quel continent se trouve le Maroc ?', "Comment appelle-t-on une grande étendue de sable ?", 'À quoi sert un barrage ?',
    'Quel est le plus grand continent ?',
    # Arts, mythes, nature, informatique
    'le peintre mélange-t-il ses couleurs ?', 'se danse sur les pointes, souvent en tutu ?', 'au son du bandonéon ?',
    'pour entrer dans la ville de Troie ?', "Quel petit dieu romain de l'amour", 'Quel cheval légendaire porte une corne',
    'quelles créatures chantent pour attirer les marins',
    'parfois quand le soleil brille pendant', 'Que perdent la plupart des arbres en automne ?', 'Quel insecte fabrique le miel ?',
    'grimpe dans les arganiers', 'Quel geste aide à protéger la planète ?', 'Quel arbre des oasis donne des dattes ?',
    'stocke de la graisse dans sa bosse', "symbole de l'Arctique, souffre de la fonte", 'la montée et la descente de la mer',
    'grand singe roux de Bornéo', "montagnes d'Afrique du Nord ?", 'un cyclone tropical très violent ?',
    'fait bouger la flèche (le curseur)', 'un programme malveillant qui se copie', "Où sont gardés les fichiers quand l'ordinateur est éteint ?",
    'stocker ses fichiers sur des serveurs', 'le fait de rentrer la balle directement depuis le départ',
    # Événements, défis
    'À quel moment de la journée se court le Grand Prix du Qatar ?', "Pourquoi n'y a-t-il pas eu de Grand Prix du Qatar en 2022 ?",
    'Pour quelle écurie Lewis Hamilton court-il depuis 2025 ?', 'premier Grand Prix du championnat du monde de F1 ?',
    'qui était le plus jeune champion du monde (23 ans', 'Dans quelle ville se joue la phase finale de la Coupe Davis 2026 ?',
    'De quel dieu Percy Jackson est-il le fils ?', "Quel objet Percy est-il accusé d'avoir volé", 'sous le nom de « M. D »',
    'En quoi Thalia a-t-elle été transformée', 'Quel objet rend Annabeth invisible ?', 'Où se trouve la Colonie des Sang-Mêlé ?',
    'les trois vieilles dames', "l'odeur de son beau-père Gabe ?", 'Où travaille Sally Jackson', "Quel goût a l'ambroisie",
    'quand Poséidon le reconnaît ?', 'au parc aquatique abandonné ?', 'Que fait Sally de Gabe', 'la cicatrice de Luke',
    'Quels oiseaux attaquent la Colonie', "l'hippocampe dont Tyson devient ami ?", 'Quel aliment Tyson adore-t-il ?',
    "Quel cadeau Calypso fait-elle", 'Quel cadeau Dédale laisse-t-il à Annabeth ?', 'le géant Antée',
    'Quel animal est Clutch', 'Quel a été le score de la finale 2026 ?', 'Que signifie la VAR', 'une première depuis 1930 ?',
]:
    noemoji(sub)

json.dump(d, open(P, 'w', encoding='utf-8'), ensure_ascii=False, indent=None, separators=(',', ':'))
print(len(done), 'corrections')
