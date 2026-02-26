import express from "express";
import { createServer as createViteServer } from "vite";
import pool, { initDb } from "./src/db/index.js";

async function startServer() {
  await initDb();
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Simple hardcoded admin auth middleware
  const adminAuth = (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    const authHeader = req.headers.authorization;
    if (authHeader === "Bearer admin-secret-token") {
      next();
    } else {
      res.status(401).json({ error: "Unauthorized" });
    }
  };

  // API Routes
  app.get("/api/profile", async (req, res) => {
    try {
      const result = await pool.query("SELECT * FROM profile WHERE id = 1");
      res.json(result.rows[0]);
    } catch (e) {
      res.status(500).json({ error: "Internal Server Error" });
    }
  });

  app.put("/api/profile", adminAuth, async (req, res) => {
    const { name, title, about, email, phone, linkedin, github } = req.body;
    try {
      await pool.query(
        `
        UPDATE profile SET name = $1, title = $2, about = $3, email = $4, phone = $5, linkedin = $6, github = $7 WHERE id = 1
      `,
        [name, title, about, email, phone, linkedin, github]
      );
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Internal Server Error" });
    }
  });

  // Generic CRUD generator for simple tables
  const createCrudRoutes = (tableName: string) => {
    app.get(`/api/${tableName}`, async (req, res) => {
      try {
        let query = `SELECT * FROM ${tableName}`;
        if (tableName === 'certifications') {
          query += ` ORDER BY sort_order ASC`;
        }
        const result = await pool.query(query);
        res.json(result.rows);
      } catch (e) {
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    app.post(`/api/${tableName}`, adminAuth, async (req, res) => {
      try {
        const keys = Object.keys(req.body);
        const values = Object.values(req.body);
        
        if (tableName === 'certifications' && !keys.includes('sort_order')) {
          const maxOrderRes = await pool.query(`SELECT MAX(sort_order) as max FROM certifications`);
          const maxOrder = maxOrderRes.rows[0].max;
          keys.push('sort_order');
          values.push((maxOrder || 0) + 1);
        }

        const placeholders = keys.map((_, i) => `$${i + 1}`).join(", ");
        const result = await pool.query(
          `INSERT INTO ${tableName} (${keys.join(", ")}) VALUES (${placeholders}) RETURNING *`,
          values
        );
        res.json(result.rows[0]);
      } catch (e) {
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    app.put(`/api/${tableName}/:id`, adminAuth, async (req, res) => {
      try {
        const id = req.params.id;
        const keys = Object.keys(req.body);
        const values = Object.values(req.body);
        const setClause = keys.map((k, i) => `${k} = $${i + 1}`).join(", ");
        const result = await pool.query(
          `UPDATE ${tableName} SET ${setClause} WHERE id = $${keys.length + 1} RETURNING *`,
          [...values, id]
        );
        res.json(result.rows[0]);
      } catch (e) {
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    app.delete(`/api/${tableName}/:id`, adminAuth, async (req, res) => {
      try {
        const id = req.params.id;
        await pool.query(`DELETE FROM ${tableName} WHERE id = $1`, [id]);
        res.json({ success: true });
      } catch (e) {
        res.status(500).json({ error: "Internal Server Error" });
      }
    });
  };

  createCrudRoutes("education");
  createCrudRoutes("work_history");
  createCrudRoutes("projects");
  createCrudRoutes("certifications");
  createCrudRoutes("positions");
  createCrudRoutes("memberships");

  app.put('/api/certifications/reorder', adminAuth, async (req, res) => {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'orderedIds must be an array' });
    }
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (let i = 0; i < orderedIds.length; i++) {
        await client.query(`UPDATE certifications SET sort_order = $1 WHERE id = $2`, [i, orderedIds[i]]);
      }
      await client.query('COMMIT');
      res.json({ success: true });
    } catch (e) {
      await client.query('ROLLBACK');
      res.status(500).json({ error: "Internal Server Error" });
    } finally {
      client.release();
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
