# Plain-text keys and credentials for the scripts, written from 1Password by `npm run env` (op inject) from
# .env.tpl. Gitignored and readable only by you; never commit or share this file. Add a key by saving it in
# 1Password and its reference to .env.tpl, then run `npm run env` again.

# The "Maccabi Online" item in Private, for `npm run live`, `export` and `endpoints`.
MACCABI_USERNAME=op://Private/uz4qprhqnzswrwqrdbxcab42oe/username
MACCABI_PASSWORD=op://Private/uz4qprhqnzswrwqrdbxcab42oe/password

# The "ElevenLabs API" item in Private, for `store-video` (narration, word-timed captions, --eleven sound).
ELEVENLABS_API_KEY=op://Private/nxf7kdnp6vh5g2ixgmj3wamseu/credential

# The "GoatCounter API" item in Private: reads the landing page's visits (maccabi-export.goatcounter.com/api/v0).
GOATCOUNTER_API_KEY=op://Private/c45bi4yffafbi2buq7f3mlkgyi/credential

# The Google PageSpeed Insights API key in Private (GCP project roni-personal-apis), for `npm run psi`.
PSI_API_KEY=op://Private/segmyoazmdgpboerfazhzacahq/credential
