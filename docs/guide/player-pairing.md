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

Le serveur expose les routes `pair/init`, `pair/claim`, `pair/approve`, `pair/status` et `pair/revoke`. L’initialisation requiert le `deviceId` et le token du player. Elle génère un PIN à six chiffres, un identifiant de session, un nonce et une expiration comprise entre 30 secondes et cinq minutes.

Le payload QR actuellement renvoyé utilise `digital-kiosk://pair` avec `pairingSessionId`, `deviceId`, `pin`, `source` et une URL de secours vers `/screens`. Le serveur accepte un `pairingSessionId` ou un PIN pour consulter le statut ou réclamer la session. Après une réclamation réussie, il renvoie `sessionToken`, distinct de l’identifiant de session de pairing.

### Limites d’intégration mobile

Le player web génère localement le QR avec l’URI `digital-kiosk://pair` et un fallback `/screens` sur l’origine serveur configurée. Le client Flutter dispose d’un scanner QR, d’une saisie PIN et d’un handler de lien configuré pour Android/iOS ; l’ouverture native redirige vers l’onglet Écrans et préremplit le ticket. Le fallback browser propose à la fois l’ouverture de l’application et l’approbation du même PIN dans le navigateur.

Sur Safari, un QR de secours peut s’afficher sur une origine HTTP locale, mais les requêtes authentifiées du Player et du gestionnaire exigent HTTPS. Configurez TLS ou un reverse proxy HTTPS et définissez `PUBLIC_ORIGIN` sur cette origine.

Le runner iOS simulateur a été compilé. Le build Android n’a pas pu être vérifié dans l’environnement courant, faute de SDK Android.

Les routes actuelles ne valident pas le nonce lors de `claim`/`approve`, ne comptent pas les tentatives PIN et ne requièrent pas de session admin pour ces opérations. Ne pas exposer le pairing à un réseau non maîtrisé avant la finalisation de ces contrôles.

### Gestion hors ligne

Le player n’est plus un composant intégré au serveur ; il garde en cache sur le terminal les dernières données utiles, avec une rétention locale configurable par défaut de 7 jours. En cas de perte de réseau ou de panne serveur, le lecteur continue à afficher le dernier contenu valide connu en local.

### Ce qui a changé

- le flow de pairing n’est plus centralisé dans l’admin web uniquement,
- l’application mobile devient le point d’entrée principal de l’association,
- le player est déporté hors du serveur et reste opérationnel en mode offline avec cache local,
- les tickets expirent au plus tard après cinq minutes et une session consommée ne peut pas être réclamée une seconde fois,
- les contrôles nonce, anti-bruteforce et l’intégration mobile native restent à finaliser.

## EN

The player now keeps a durable identity made of `deviceId`, device name and token. That identity is restored from web storage and, on Windows Electron, from a dedicated local file store.

The pairing API and mobile UI are wired:

1. the player initializes a ticket and receives a session ID, six-digit PIN, QR URI and expiry,
2. Flutter scans the QR or accepts a PIN, and Android/iOS deep links open the pairing tab,
3. the browser fallback opens the same ticket and can approve it without the mobile app,
4. claim/approve return a `sessionToken`; consumed sessions cannot be claimed again,
5. nonce validation and PIN attempt limits remain outstanding; the Android build still needs a configured SDK.
