import mysql from "mysql2/promise";
import options from "./db-options.js";

const pool = mysql.createPool(options);

pool
  .getConnection()
  .then((res) => console.log(`Connected to ${res.config.database} database`))
  .catch((err) => console.log(err));

export default pool;
