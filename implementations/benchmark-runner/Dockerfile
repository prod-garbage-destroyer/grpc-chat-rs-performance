FROM node:20-alpine

WORKDIR /runner

COPY package.json ./
RUN npm install --omit=dev

COPY benchmark.js ./

CMD ["node", "benchmark.js"]
