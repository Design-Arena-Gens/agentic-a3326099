## Visuell AI-analys

En Next.js-applikation som låter dig fånga bilder via kamera eller filuppladdning, och därefter analysera dem med en fördefinierad prompt mot OpenAI:s multimodala modeller. Du kan lägga till kompletterande instruktioner som skickas tillsammans med prompten.

### Förutsättningar

- Node.js 18.17 eller senare
- En giltig `OPENAI_API_KEY`

Valfria miljövariabler:

```
IMAGE_ANALYSIS_MODEL=gpt-4o-mini      # Standardmodell om inget anges
IMAGE_ANALYSIS_PROMPT="Din specialiserade prompt"
```

### Kom igång

```bash
cd web
npm install
npm run dev
```

Öppna `http://localhost:3000` i en webbläsare. Ge kamerabehörighet om du vill fotografera direkt i appen, eller ladda upp befintliga bilder. Klicka på **Skicka till AI** för att trigga analysen.

### Produktion

Bygg för produktion med:

```bash
npm run build
npm run start
```

Projektet är optimerat för att kunna deployas på Vercel.
