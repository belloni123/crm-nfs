FROM node:20-slim

WORKDIR /app

# Instala openssl e ferramentas essenciais para compilação
RUN apt-get update -y && apt-get install -y openssl python3 ffmpeg poppler-utils ca-certificates make g++ && rm -rf /var/lib/apt/lists/*

# Copia arquivos de definição de dependências
COPY package.json package-lock.json* ./

# Instala dependências em produção
RUN npm ci --legacy-peer-deps

# Copia os arquivos de código
COPY . .

# Executa o generate do Prisma
RUN npx prisma generate

# Executa o build da aplicação Next.js
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# O Coolify disponibiliza DATABASE_URL como build secret/argument. Persistimos
# somente na configuração da imagem para o entrypoint; nenhum segredo fica no Git.
ARG DATABASE_URL
ENV DATABASE_URL=$DATABASE_URL

# Expõe a porta que a aplicação roda
EXPOSE 3000

ENV PORT=3000
ENV NODE_ENV=production

# Faz baseline seguro de bancos legados, aplica somente migrations versionadas e
# confirma que a quantidade de leads não mudou. Seed nunca roda em produção.
CMD ["sh", "-c", "if [ -z \"$DATABASE_URL\" ]; then export DATABASE_URL=\"$(node scripts/resolve-database-url.js)\"; fi; node scripts/migrate-production.js && npm run start"]
