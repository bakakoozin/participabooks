import { readFileSync } from "node:fs";

const options = {
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
};

if (process.env.DB_SSL === "true") {
  options.ssl = process.env.DB_SSL_CA_PATH
    ? { ca: readFileSync(process.env.DB_SSL_CA_PATH) }
    : {};
}
if (process.env.DB_SERVER_PUBLIC_KEY_PATH) {
  options.serverPublicKey = readFileSync(process.env.DB_SERVER_PUBLIC_KEY_PATH);
}
if (process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true") {
  options.allowPublicKeyRetrieval = true;
}

export default options;