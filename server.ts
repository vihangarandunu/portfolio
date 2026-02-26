import express from "express";
import { createServer as createViteServer } from "vite";
import db from "./src/db/index.js";

async function startServer() {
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
  app.get("/api/profile", (req, res) => {
    const profile = db.prepare("SELECT * FROM profile WHERE id = 1").get();
    res.json(profile);
  });

  app.put("/api/profile", adminAuth, (req, res) => {
    const { name, title, about, email, phone, linkedin, github } = req.body;
    db.prepare(
      `
      UPDATE profile SET name = ?, title = ?, about = ?, email = ?, phone = ?, linkedin = ?, github = ? WHERE id = 1
    `,
    ).run(name, title, about, email, phone, linkedin, github);
    res.json({ success: true });
  });

  // Generic CRUD generator for simple tables
  const createCrudRoutes = (tableName: string) => {
    app.get(`/api/${tableName}`, (req, res) => {
      let query = `SELECT * FROM ${tableName}`;
      if (tableName === 'certifications') {
        query += ` ORDER BY sort_order ASC`;
      }
      const items = db.prepare(query).all();
      res.json(items);
    });

    app.post(`/api/${tableName}`, adminAuth, (req, res) => {
      const keys = Object.keys(req.body);
      const values = Object.values(req.body);
      
      if (tableName === 'certifications' && !keys.includes('sort_order')) {
        const maxOrder = db.prepare(`SELECT MAX(sort_order) as max FROM certifications`).get() as { max: number };
        keys.push('sort_order');
        values.push((maxOrder.max || 0) + 1);
      }

      const placeholders = keys.map(() => "?").join(", ");
      const stmt = db.prepare(
        `INSERT INTO ${tableName} (${keys.join(", ")}) VALUES (${placeholders})`,
      );
      const info = stmt.run(...values);
      res.json({ id: info.lastInsertRowid, ...req.body });
    });

    app.put(`/api/${tableName}/:id`, adminAuth, (req, res) => {
      const id = req.params.id;
      const keys = Object.keys(req.body);
      const values = Object.values(req.body);
      const setClause = keys.map((k) => `${k} = ?`).join(", ");
      const stmt = db.prepare(
        `UPDATE ${tableName} SET ${setClause} WHERE id = ?`,
      );
      stmt.run(...values, id);
      res.json({ id, ...req.body });
    });

    app.delete(`/api/${tableName}/:id`, adminAuth, (req, res) => {
      const id = req.params.id;
      db.prepare(`DELETE FROM ${tableName} WHERE id = ?`).run(id);
      res.json({ success: true });
    });
  };

  createCrudRoutes("education");
  createCrudRoutes("work_history");
  createCrudRoutes("projects");
  createCrudRoutes("certifications");
  createCrudRoutes("positions");
  createCrudRoutes("memberships");

  app.put('/api/certifications/reorder', adminAuth, (req, res) => {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'orderedIds must be an array' });
    }
    
    const stmt = db.prepare(`UPDATE certifications SET sort_order = ? WHERE id = ?`);
    const transaction = db.transaction((ids: number[]) => {
      ids.forEach((id, index) => {
        stmt.run(index, id);
      });
    });
    
    transaction(orderedIds);
    res.json({ success: true });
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
