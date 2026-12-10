# Player & Pairing

## FR

### Enrôlement

Le player génère une identité durable composée d’un `deviceId`, d’un nom d’appareil et d’un token. Cette identité est conservée via:

- `localStorage`,
- IndexedDB / système KV si disponible,
- stockage Electron dédié pour les shells Windows.

Le Player détecte les serveurs centraux du réseau local via DNS-SD/mDNS (`_digital-kiosk._tcp`). En l’absence de serveur, il réessaie sans demander d’URL. Si plusieurs instances sont détectées, il ne choisit pas arbitrairement une instance : lors de l’appairage, il envoie une demande à chaque serveur joignable et surveille chaque ticket. En mode `player:dev`, le serveur local configuré est aussi ajouté aux cibles. Le premier serveur qui approuve l’appareil termine l’appairage. N’approuvez l’appareil que sur un seul serveur pour éviter de créer plusieurs écrans. Si toutes les demandes sont refusées, **Réessayer** crée de nouveaux tickets. L’approbation reste exclusivement dans l’expérience d’administration.

La découverte native est intégrée à Android et iOS. L’annonce DNS-SD expose le port HTTP réellement écouté et, si `PUBLIC_ORIGIN` est une origine HTTPS canonique utilisable, cette origine séparément. Les deux plateformes n’utilisent que cette origine HTTPS avec un certificat de confiance; sans elle, le serveur reste indisponible pour le Player. Le client ne transmet aucun ticket ni token au service HTTP ou au nom `.local`. iOS requiert l’autorisation réseau local d’Apple au premier accès.

### API de pairing disponible

Le serveur expose les routes `pair/init`, `pair/status`, `pair/lookup`, `pair/approve`, `pair/reject`, `pair/claim` et `pair/revoke`. L’initialisation transmet le `deviceId`, la clé publique du Player et, si elle est connue, l’instance ciblée. Le serveur génère un PIN à huit chiffres, un ticket, un nonce et une expiration.

Le Player conserve son identifiant et sa clé privée quand un jeton n’est plus accepté. Il affiche alors une demande de reconnexion. Si le serveur retrouve le même `deviceId`, la même empreinte de clé et l’écran existant, le compagnon marque la demande comme une reconnexion. Après validation du QR ou du PIN et approbation, le serveur conserve le nom, les affectations et l’UUID de l’écran, révoque ses anciens jetons actifs et en délivre un nouveau. Une clé différente ou un écran supprimé nécessite un nouvel appairage.

### Limites d’intégration mobile

Le player web génère un QR `digital-kiosk://pair` et affiche le même PIN à huit chiffres. Le client Flutter dispose d’un scanner QR, d’une saisie PIN et d’un handler de lien configuré pour Android/iOS. Le navigateur d’administration propose aussi la vérification du PIN. Pour un écran reconnu, ces deux parcours proposent une reconnexion sans créer un autre écran.

Sur Safari, un QR de secours peut s’afficher sur une origine HTTP locale, mais les requêtes authentifiées du Player et du gestionnaire exigent HTTPS. Configurez TLS ou un reverse proxy HTTPS et définissez `PUBLIC_ORIGIN` sur cette origine.

Le runner iOS simulateur a été compilé. Le build Android n’a pas pu être vérifié dans l’environnement courant, faute de SDK Android.

La validation de la demande exige une session d’administration autorisée; le Player doit également prouver la possession de sa clé privée et du nonce associé au ticket. N’approuvez un ticket qu’après avoir vérifié le QR ou le PIN sur l’appareil visé.

### Gestion hors ligne

Le player n’est plus un composant intégré au serveur ; il garde en cache sur le terminal les dernières données utiles, avec une rétention locale configurable par défaut de 7 jours. En cas de perte de réseau ou de panne serveur, le lecteur continue à afficher le dernier contenu valide connu en local.

### Ce qui a changé

- le flow de pairing n’est plus centralisé dans l’admin web uniquement,
- l’application mobile devient le point d’entrée principal de l’association,
- le player est déporté hors du serveur et reste opérationnel en mode offline avec cache local,
- les tickets expirent au plus tard après cinq minutes et une session consommée ne peut pas être réclamée une seconde fois,
- les contrôles nonce, anti-bruteforce et l’intégration mobile native restent à finaliser.

## EN

The player keeps a durable `deviceId` and private key alongside its device name and token. If the server rejects the device token, it can create a reconnection request without changing that identity.

The pairing API and mobile UI are wired:

1. the player initializes a ticket and receives an eight-digit PIN, QR URI and expiry,
2. Flutter scans the QR or accepts a PIN, and Android/iOS deep links open the pairing tab,
3. the browser fallback can verify the same PIN,
4. when `deviceId` and the public-key fingerprint match an existing screen, approval reuses its screen UUID, name, and assignments and replaces the device token,
5. a different key or deleted screen follows the normal new-screen approval flow.
