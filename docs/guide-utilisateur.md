# Guide utilisateur

*[Read this guide in English](user-guide.md)*

Ce guide s'adresse aux personnes qui utilisent Pensa, pas à celles qui
l'installent. Pour mettre une instance en place, voir
[le guide de déploiement](deployment.md) (en anglais).

Pensa porte l'organisation des cadeaux de famille à votre place : qui veut
quoi, quelle date approche, qui offre quoi, et ce qui a déjà été offert. Une
règle commande tout le reste, et autant la connaître tout de suite :
**vous ne verrez jamais ce qui vous est destiné.**

## Installer Pensa

Ouvrez Pensa dans le navigateur du téléphone, connectez-vous, ouvrez le menu
principal de l'application et choisissez **Installer Pensa**. Si le navigateur
propose une fenêtre d'installation, suivez ses instructions. Sinon :

- Sur Firefox Android, ouvrez le menu ⋮ de Firefox et choisissez **Installer**
  ou **Ajouter à l'écran d'accueil**.
- Sur les autres navigateurs Android, cherchez **Installer l'application** ou
  **Ajouter à l'écran d'accueil** dans le menu du navigateur.
- Sur iPhone ou iPad, ouvrez le menu **Partager** du navigateur et choisissez
  **Sur l'écran d'accueil**. Si l'option manque, ouvrez Pensa dans Safari et
  réessayez.

Les noms et la disponibilité des menus varient selon le navigateur et sa
version. L'interface reste
accessible hors ligne après l'installation, mais la connexion et le
chargement ou la modification des données du compte et des cadeaux nécessitent
une connexion réseau.

![L'installation de Pensa dans le menu de l'application](images/fr/install.png)

### Enregistrer les listes pour les achats hors ligne

Lorsque vous êtes connecté, ouvrez **Mes envies** puis choisissez
**Enregistrer mes listes hors ligne**. Pensa enregistre sur cet appareil votre
propre liste et les listes des membres de votre foyer que vous gérez et pouvez
consulter. Cette copie est en lecture seule et reste dans ce profil de
navigateur jusqu'à sa suppression, votre déconnexion ou un changement de
compte. Toute personne pouvant utiliser ce profil peut consulter les listes
enregistrées : protégez donc votre appareil et votre profil.

Pensa actualise la copie à la reconnexion et vérifie à nouveau les droits
d'accès aux listes gérées. Entre-temps, les réservations et disponibilités,
notamment celles des listes gérées, peuvent être périmées. Les modifications
hors ligne ne sont ni enregistrées ni synchronisées.

## Entrer dans l'application

On ne s'inscrit pas à Pensa comme sur un site quelconque. Une instance
appartient à une famille et on y entre **sur invitation**, jamais en cherchant
quelqu'un.

Trois portes, selon ce qu'on vous a donné :

- **Un code d'invitation de foyer.** Saisissez-le sur le formulaire
  d'inscription et vous rejoignez les personnes avec qui vous vivez, qui
  partagent déjà une liste de proches à qui offrir.
- **Un code d'invitation de famille.** Saisissez-le sur le formulaire
  d'inscription et vous obtenez votre propre foyer, déjà rattaché à cette
  famille.
- **Un code de récupération.** Quelqu'un tenait une liste pour vous — un parent,
  le plus souvent. Choisissez *J'ai un code de récupération* sur l'écran de
  connexion : la liste écrite à votre nom devient la vôtre, avec votre e-mail et
  votre mot de passe.

Si vous êtes la toute première personne sur une instance neuve, l'inscription
est ouverte sans aucun code. Après vous, elle se referme.

![L'écran de connexion](images/fr/sign-in.png)

::: tip Foyer ou famille ?
Un **foyer**, ce sont les personnes qui vivent ensemble. Une **famille** relie
plusieurs foyers : le vôtre, celui de vos parents, celui de votre belle-famille.
Vous pouvez appartenir à plusieurs familles, et elles ne se voient jamais entre
elles : chaque vue de famille n'affiche que les membres de cette famille-là.
:::

Votre foyer a des **administrateurs**. Ce sont eux qui acceptent les invitations
de famille, ajoutent les membres qui ne peuvent pas se connecter et renomment
les choses. La première personne d'un foyer l'est automatiquement.

Utilisez **Mon foyer** pour gérer les personnes qui vivent avec vous et
**Mes familles** pour parcourir, créer ou rejoindre les familles et gérer leurs foyers.

![L'écran des familles, avec leurs foyers et leurs membres](images/fr/families.png)

![L'écran du foyer et ses membres](images/fr/household.png)

## Votre profil

Deux champs de votre profil travaillent en arrière-plan :

- **La date de naissance** crée votre occasion d'anniversaire et permet
  d'afficher les âges.
- **La fête** (`MM-JJ`, facultatif) crée votre occasion de fête. Sans elle,
  l'occasion ne revient simplement jamais.

Le reste — nom, e-mail, mot de passe — est ce à quoi vous vous attendez.

![La page de profil](images/fr/profile.png)

## Notifications

Ouvrez **Notifications** dans le menu ou avec le compteur de messages non lus
dans l'en-tête. Consultez un message, suivez ses liens, filtrez les messages
non lus ou marquez tout comme lu. La boîte s'actualise au retour dans
l'application et tant qu'elle reste ouverte.

Dans **Préférences de notification** (également sur votre profil), choisissez
**Dans l'application** et **Push navigateur** séparément pour chaque type :
nouvelles envies, occasions à venir, avancement des cadeaux, demandes reçues,
participations acceptées ou refusées, ajout à un cadeau, annulations et listes
gérées vides. Les notifications internes sont activées par défaut, le push
est désactivé. Vous pouvez activer le push sans conserver ce type dans la boîte.
Désactiver un type dans l'application masque aussi ses anciens messages et leur
compteur. Le réactiver réaffiche les messages conservés encore accessibles,
avec leur état de lecture, sans relancer les envois annulés ni rattraper les
événements survenus pendant la désactivation.

Les ajouts d'envies sont regroupés après une heure sans ajout, avec une attente
maximale de quatre heures. Les rappels d'occasions arrivent 14 et 3 jours avant,
à 09:00 dans le fuseau choisi, même si un cadeau est déjà prévu. Seuls les
administrateurs du foyer reçoivent les rappels de listes gérées vides. Aucun
message ne révèle les cadeaux qui vous sont destinés.

Pour recevoir le push, activez les types souhaités puis choisissez **Autoriser
le push sur cet appareil**. L'autorisation n'est demandée qu'après cette action.
L'administrateur doit utiliser HTTPS ; les clés push sont configurées
automatiquement. La prise en charge
dépend du navigateur. Sur iPhone/iPad, utilisez une version compatible d'iOS
et ajoutez d'abord Pensa à l'écran d'accueil. Gardez une session authentifiée
dans le navigateur abonné : Pensa vérifie le compte avant d'afficher un message.
La déconnexion désabonne l'appareil associé à cette session.

Après l'abonnement, choisissez **Envoyer une notification de test** sur cet
appareil. Le test part immédiatement, même pendant les heures de silence. La
confirmation indique que le service push l'a accepté, pas qu'il s'est affiché :
si rien n'apparaît, vérifiez les autorisations du site dans le navigateur et
les réglages de notification du téléphone ou de l'ordinateur. Le test n'active
aucun type de notification. Les push habituels respectent toujours les
préférences et horaires ci-dessus.

**Les détails des cadeaux peuvent apparaître sur l'écran verrouillé.** Évitez
d'abonner un appareil partagé si cela risque de gâcher une surprise. Un message
déjà livré ne peut pas être retiré de façon fiable. Le push n'est pas garanti
et attend entre 21:00 et 09:00 dans le fuseau des notifications.
**Désabonner cet appareil** ne concerne que ce navigateur ; **Désactiver tous
les push** désactive chaque type sur tous vos appareils. La boîte fonctionne
sans push. Les e-mails ne sont pas inclus.

![Choix indépendants des types et canaux de notification](images/fr/notifications.png)

## Écrire sa liste d'envies

Votre liste est une liste d'**envies**. Une envie, c'est un titre, et
éventuellement un lien, un prix, des étiquettes et une description.

Le plus rapide est de **coller un lien**. L'application va lire la page et
remplit le nom, l'image et le prix pour vous ; corrigez ce qu'elle a mal compris
avant d'enregistrer. Si le site refuse de se laisser lire — certains refusent —
saisissez le titre vous-même, l'envie fonctionnera exactement pareil.

![Une liste d'envies, avec étiquettes, prix et réordonnancement](images/fr/my-wishes.png)

Glissez une envie ou utilisez ses flèches pour changer sa priorité, sur votre
liste ou celle d'un membre géré par votre foyer. Les flèches surmontées d'une
barre placent directement une envie en premier ou en dernier. Les déplacements apparaissent
immédiatement ; Pensa enregistre automatiquement l'ordre final après une courte
pause, sans recharger les autres listes. Attendez **Ordre enregistré** avant de
fermer la page. Vous pouvez visiter un autre écran de Pensa pendant
l'enregistrement. En cas d'échec, le nouvel ordre reste visible avec un
avertissement **Ordre non enregistré** : utilisez **Réessayer** lorsque la
connexion ou la limite de requêtes le permet. Les déplacements suivants ne
provoquent pas de nouvelles tentatives répétées.

![Ordre de la liste enregistré après réorganisation](images/fr/wishlist-saving.png)

Si une erreur temporaire ou un excès de requêtes empêche Pensa de vérifier
votre session, l'application affiche **Vérification de la session impossible**,
pas le formulaire de connexion. Utilisez **Réessayer** une fois le problème
résolu ; une nouvelle connexion n'est nécessaire que si la session a
réellement expiré.

Les **étiquettes** sont du texte libre : *livres*, *vélo*, *petites choses*.
Ce sont elles qui permettront à quelqu'un qui lit votre liste de n'en garder que
la partie qui l'intéresse.

::: tip Déjà sur la liste ?
Si la liste contient déjà une envie avec le même lien ou le même nom — sans tenir
compte des majuscules, des accents, des espaces ni des paramètres de suivi du
lien — Pensa montre les deux côte à côte avant d'enregistrer. **Annuler l'ajout**
laisse la liste telle quelle, **Voir l'envie existante** ouvre celle qui y est déjà, et
**Ajouter quand même** enregistre la nouvelle lorsqu'il s'agit vraiment d'une
autre envie, une autre taille par exemple. Seule la liste visible de cette
personne est comparée : la même idée sur la liste de quelqu'un d'autre n'est
jamais signalée.
:::

![L'alerte de doublon, qui compare l'envie existante et la nouvelle](images/fr/duplicate-warning.png)

::: warning Ce qui reste modifiable
Une fois l'envie enregistrée, son **nom ne change plus jamais** — même après
une réservation — pour que personne vérifiant une réservation ne découvre un
autre objet dessous. Tout le reste — le lien, l'image, le prix, la description
et les étiquettes — reste modifiable ou effaçable à tout moment, par vous ou
par la personne qui gère la liste d'un membre géré. Modifier ces informations
ne touche jamais à une réservation existante. Supprimer une envie ne la détruit
pas non plus : elle disparaît de votre liste pendant qu'une réservation qui s'y
rattache continue de fonctionner.
:::

Notez librement, et à l'avance. Une envie glissée en mars, c'est tout l'intérêt :
c'est celle dont personne ne se serait souvenu en décembre.

Chaque envie a aussi son propre lien : la petite icône de permalien à côté
ouvre une page centrée sur cette seule envie, sans rien d'autre. Pratique à
partager avec quelqu'un qui n'a besoin de voir que cette idée-là ; elle
n'ouvre jamais plus de droits que l'envie n'en donnait déjà.

## Les occasions

Les occasions sont les dates auxquelles les cadeaux se rattachent. Vous ne créez
jamais les plus courantes, elles existent déjà :

| Type | D'où elle vient |
| --- | --- |
| Anniversaire | de la date de naissance de chaque profil |
| Fête | du champ *fête*, facultatif, de chaque profil |
| Date fixe | d'un mois et d'un jour définis pour la famille, comme Noël |

Elles sont classées **dans l'ordre chronologique à partir d'aujourd'hui**, pas
par ordre alphabétique : ce qui approche est en haut et ce sur quoi vous ne
pouvez plus agir ne vous encombre pas. Chaque occurrence porte son année, si
bien que *Noël 2026* et *Noël 2027* sont deux cibles distinctes.

Si vous appartenez à deux familles, une occasion présente dans les deux
n'apparaît qu'une fois.

Sur le tableau de bord, chaque occasion à venir est cliquable : elle ouvre
directement la liste de la personne concernée.
La section **Les personnes de mes familles** donne aussi accès à chaque liste,
même sans occasion à venir ou si la liste est vide. Une personne présente dans
plusieurs de vos familles n'apparaît qu'une fois.

![Les personnes de vos familles sur le tableau de bord](images/fr/dashboard-people.png)

## Offrir : lire une liste et réserver

Ouvrez la liste de quelqu'un et vous voyez ses envies. Vous pouvez la réduire
par étiquette, par tranche de prix et par disponibilité — ce dernier filtre,
elle ne le verra jamais sur sa propre liste.

![La liste d'envies de quelqu'un d'autre, avec ses filtres](images/fr/person-wishes.png)

**Réserver** une envie le signale au reste de la famille, et ne dit strictement
rien à la personne concernée. Elle ne verra ni qui a réservé, ni que quelque
chose a été réservé.

Une réservation se rattache à une ou plusieurs **occurrences** : le prochain
anniversaire, le Noël suivant, ou les deux à la fois quand un seul cadeau couvre
deux occasions. Le formulaire propose la prochaine occurrence et celle d'après.

![Réserver une envie pour une ou plusieurs occasions](images/fr/reserve.png)

::: tip Impossible de réserver deux fois le même cadeau par accident
Deux personnes qui cliquent à la même seconde ne peuvent pas l'obtenir toutes
les deux. La seconde est prévenue qu'il vient d'être pris, avant tout achat.
:::

## Suivre jusqu'au bout

Une réservation n'est pas un état, c'est une petite tâche à finir. Elle passe
par quatre étapes :

**Réservé → Acheté → Emballé → Offert**

Cochez-les au fur et à mesure. Ce qu'il vous reste à faire remonte sur votre
tableau de bord, avec sa date : l'application est une liste de choses à faire
plutôt qu'une étagère d'étiquettes. À la dernière étape cochée, le cadeau bascule
dans l'historique.

![Le tableau de bord : les prochaines occasions et ce qu'il reste à faire](images/fr/dashboard.png)

![Les réservations et leur avancement](images/fr/reservations.png)

**Préparer un cadeau à deux dans le foyer.** Invitez l'autre parent ou membre
du foyer comme participant. Les participants du foyer de l'organisateur peuvent
aussi gérer le cadeau : changer les occasions et les participants, ouvrir ou
fermer les participations, modifier un cadeau hors liste, faire avancer toutes
les étapes, annuler et accepter ou refuser les demandes de participation. Leur
tableau de bord indique aussi ce qu'il reste à faire. L'organisateur d'origine
reste identifié et inclus parmi les participants. Ces droits cessent lorsqu'une
personne ne participe plus ou quitte le foyer de l'organisateur. Habiter ensemble
ne donne aucun accès à lui seul, et le bénéficiaire ne voit toujours jamais son
propre cadeau.

![Un participant du foyer gère un cadeau partagé](images/fr/household-co-management.png)

## Les cadeaux que personne n'a demandés

Tous les cadeaux ne sortent pas d'une liste. Un **cadeau hors liste** est une
réservation créée directement pour une personne et une occasion, sans envie
derrière : l'idée que vous avez eue tout seul.

Prévoyez-en un en haut de la liste d'une personne, à côté de l'action pour voir
la liste d'un membre, à côté d'une prochaine occasion, ou dans **Réservations**.
Le bénéficiaire et l'occasion sont préremplis si vous partez de ce contexte,
mais restent toujours modifiables. Changer de bénéficiaire charge ses occasions
avant de permettre l'enregistrement. Le cadeau est privé par défaut ; cochez
**Visible et ouvert aux participations** pour permettre aux proches de demander
à participer.

Pour chaque cadeau, les participants invités appartiennent aux familles du
bénéficiaire, et non aux autres familles de l'organisateur. Changer le
bénéficiaire d'un cadeau hors liste efface la sélection de participants.

Il peut être :

- **privé**, visible de vous et des participants invités pendant sa préparation ; ou
- **visible** par le reste de la famille, pour que d'autres puissent demander à
  participer.

Dans les deux cas, la personne qui le recevra ne voit rien.
Ces choix concernent la préparation. Une fois offert, même un cadeau privé est
partagé dans l'historique de la famille actuelle du bénéficiaire, toujours sans
être visible par le bénéficiaire.

Si une envie réservée est supprimée, l'engagement devient un **cadeau hors
liste privé**. Les détails, participants, occasions et l'avancement sont
conservés ; les demandes de participation sont fermées. L'organisateur et les
participants de son foyer peuvent modifier le cadeau et poursuivre sa préparation.

## À plusieurs sur un même cadeau

Sur une réservation ouverte aux participations, les autres peuvent **demander à
participer**. La personne qui organise le cadeau ou un participant de son foyer
accepte ou refuse. Les
participants acceptés voient alors le cadeau et apparaissent dans son historique
aux côtés de l'organisateur.

C'est la conversation qui se tient d'ordinaire dans le dos de quelqu'un, dans un
groupe de discussion — sauf qu'ici la personne ne peut pas tomber dessus.

## Tenir une liste pour quelqu'un qui ne se connecte pas

Les enfants, et toute personne qui ne doit pas avoir de compte, existent dans
Pensa comme **membres gérés** : de vraies personnes, avec une date de naissance,
des occasions et une liste d'envies, mais aucun moyen de se connecter.

N'importe quel administrateur de leur foyer les crée et écrit leur liste. De
l'extérieur, rien ne change : le reste de la famille voit une liste ordinaire et
y réserve sans jamais apprendre qui l'a écrite. Votre tableau de bord vous
rappelle qu'une liste gérée est encore vide, pour qu'un anniversaire n'arrive pas
sans rien dessus.

À la création, *Mon foyer → Ajouter un membre sans compte* demande
un prénom, un nom, une date de naissance et, facultativement, une **date de
fête**. Sans elle, l'occasion *Fête* n'est jamais annoncée pour cette personne.
Si vous l'avez oubliée, ou si une date est fausse, *Modifier la fiche* à côté de
son nom rouvre toute la fiche — nom, date de naissance et date de fête — et
l'enregistre sur place.

**Arriver vite sur sa liste.** Inutile de passer par l'écran famille : les
listes que tient votre foyer apparaissent sur votre tableau de bord, et une
rangée de raccourcis est posée en haut de *Mes envies*. Un clic passe de votre
liste à la sienne, et inversement.

![La liste d'un membre géré, tenue par le foyer](images/fr/managed-list.png)

Personne ne reste géré pour toujours. Deux sorties :

- **Un code de récupération.** Générez-le, remettez-le, et la personne ouvre son
  propre compte depuis l'écran de connexion, en choisissant son e-mail et son mot
  de passe, et en gardant toutes les envies déjà écrites.
- **Des identifiants définis par un administrateur**, pour quelqu'un qui n'est
  pas là pour le faire lui-même.

Une fois son compte à elle, la personne peut **quitter le foyer** et obtenir le
sien, rattaché automatiquement aux mêmes familles : déménager ne fait pas sortir
du cercle des cadeaux. Elle ou un administrateur peut le déclencher. Un foyer ne
perd jamais son dernier membre ni son dernier administrateur, et un membre géré
n'est jamais administrateur.

Les administrateurs d'une famille peuvent nommer ou retirer d'autres
administrateurs depuis la gestion de la famille. Seuls les membres avec un
compte sont éligibles, le dernier administrateur ne peut pas être retiré, et
les droits des foyers ne changent pas.

## Ce qui a déjà été offert

Une fois marqué comme offert, un cadeau est conservé dans l'**historique**,
consultable par les personnes qui partagent actuellement une famille avec son
bénéficiaire, **sauf le bénéficiaire**, même s'il était privé pendant sa préparation.
Il répond à la question qui cause le plus de doublons : *qu'est-ce qu'on lui a
déjà offert ?*

Chaque entrée indique le cadeau et son bénéficiaire, avec l'organisateur,
les participants, l'occasion et la date du cadeau lorsque ces informations
sont disponibles. Si la date du cadeau n'a pas été conservée, la date
d'enregistrement est indiquée comme telle. Un bénéficiaire indisponible est
signalé ; les informations facultatives manquantes ne sont pas devinées.

Choisissez un **Bénéficiaire** pour revoir ses cadeaux accessibles, pour toutes
les occasions et années enregistrées. Triez par **Plus récents d'abord** (par
défaut), **Plus anciens d'abord** ou **Bénéficiaire (A-Z)**, avec les cadeaux les
plus récents en premier pour chaque personne. Le sélecteur ne contient que les
personnes présentes dans l'historique accessible ; une sélection indisponible
n'affiche aucun cadeau et peut être effacée en choisissant **Tous les bénéficiaires**.
Les filtres et le tri restent dans l'adresse lors des retours et avances du navigateur.
Quitter les familles communes retire cet accès, même si vous avez organisé le
cadeau ou participé. Le bénéficiaire ne voit jamais ses propres cadeaux dans l'historique.

![L'historique, filtré et trié](images/fr/history.png)

La **recherche** couvre les personnes, les envies et les cadeaux déjà offerts de
vos familles communes. Chaque résultat d'envie indique la personne à qui
appartient la liste. Les cadeaux hors liste, les envies supprimées et les
cadeaux déjà offerts n'apparaissent pas comme envies, et vos propres résultats ne
révèlent jamais les réservations. Les cadeaux déjà offerts apparaissent comme
résultats **Déjà offert** — retrouvés par leur nom, leur bénéficiaire, leur
organisateur, leurs participants ou leur occasion — selon exactement la même
règle que l'historique : jamais pour leur bénéficiaire. **Voir** ouvre
l'historique sur ce bénéficiaire, avec le cadeau mis en évidence.
Pendant la recherche, les anciens résultats disparaissent et le chargement
ou les erreurs sont affichés.

![La recherche qui retrouve un cadeau déjà offert](images/fr/search-history.png)

## Français et anglais

Toute l'interface bascule d'une langue à l'autre en un clic, et retient votre
choix dans votre navigateur. Les dates, les prix et les messages d'erreur
suivent. Ce que les gens ont saisi — titres d'envies, descriptions, étiquettes —
n'est jamais traduit, parce que cela leur appartient.

## La règle : vous ne verrez jamais ce qui vous est destiné

Ce n'est pas une option à activer. C'est la façon dont l'application est
construite.

- Vous ne pouvez pas voir qui a réservé quelque chose sur votre liste, ni même
  que quelque chose a été réservé.
- Vous ne pouvez pas voir un cadeau hors liste qui vous est destiné, privé ou
  visible.
- Vous ne pouvez pas voir qui participe à un cadeau pour vous, ni combien de
  personnes.

L'application ne se contente pas de masquer ces éléments derrière un message
disant que vous n'y avez pas droit : elle répond comme s'ils n'existaient pas,
car *s'entendre dire qu'on n'a pas le droit* serait déjà un indice. C'est pour
cela que Pensa peut être partagé avec toute la famille sans que personne n'ait à
faire attention où il clique.

L'historique permet de revoir les cadeaux offerts aux autres membres de vos
familles actuelles, jamais ceux qui vous sont destinés.

## Questions fréquentes

**Puis-je utiliser Pensa avec une partie seulement de ma famille ?**
Oui, c'est à cela que servent les foyers et les familles. Un foyer rejoint
plusieurs familles, et chaque famille ne voit que ses propres membres.

**J'ai réservé quelque chose et j'ai changé d'avis.**
Annulez la réservation : l'envie redevient disponible pour les autres, et la
personne concernée n'en aura rien su, ni dans un sens ni dans l'autre.

**Quelqu'un dans la famille n'a pas de compte et n'en aura jamais.**
Ajoutez-le comme membre géré. Sa liste utilise les mêmes contrôles d'affichage
et de réorganisation que *mes envies*, et le reste de la famille la voit comme
celle de n'importe qui d'autre.

**Mes données sont-elles en sécurité ?**
Pensa est un projet personnel, pas un service commercial : il a été
[entièrement généré par une IA](../README.md#this-project-was-entirely-generated-by-ai)
et ne vient avec aucune garantie. La personne qui héberge votre instance en est
responsable. N'y mettez que ce que vous pourriez perdre.

---

Curieux de la mécanique derrière tout cela ? [What Pensa does](features.md)
décrit le même terrain du point de vue du produit, et
[the API reference](api.md) du point de vue du code — les deux en anglais.
