import db from "../config/db.js";
import { fold } from "./scheduleChat.service.js";

export const normalize = value => fold(value).replace(/[^a-z0-9]+/g, " ").trim();

function invalid(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

function field(value, max, name) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max || text.includes("\0")) invalid(name + " cần từ 1 đến " + max + " ký tự.");
  return text;
}

function parseId(id) {
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) invalid("Mã không hợp lệ.");
  return Number(id);
}

export async function listDocuments() {
  return (await db.query("SELECT id,title,audience,updated_at FROM qq_documents ORDER BY updated_at DESC,id DESC")).rows;
}

export async function getDocument(id) {
  const { rows } = await db.query("SELECT id,title,audience,body FROM qq_documents WHERE id=$1", [parseId(id)]);
  return rows[0] || invalid("Tài liệu không còn tồn tại.", 404);
}

export async function saveDocument(input, id) {
  const title = field(input?.title, 140, "Tiêu đề");
  const body = field(input?.body, 60000, "Nội dung");
  const audience = input?.audience ?? "ADMIN";
  if (!["ALL", "ADMIN"].includes(audience)) invalid("Phạm vi tài liệu không hợp lệ.");
  const params = [title, body, audience, normalize(title + " " + body)];
  let sql = "INSERT INTO qq_documents(title,body,audience,search) VALUES ($1,$2,$3,to_tsvector('simple',$4))";
  if (id != null) {
    params.push(parseId(id));
    sql = "UPDATE qq_documents SET title=$1,body=$2,audience=$3,search=to_tsvector('simple',$4),updated_at=now() WHERE id=$5";
  }
  const { rows } = await db.query(sql + " RETURNING id,title,audience,updated_at", params);
  return rows[0] || invalid("Tài liệu không còn tồn tại.", 404);
}

export async function deleteDocument(id) {
  const result = await db.query("DELETE FROM qq_documents WHERE id=$1", [parseId(id)]);
  if (!result.rowCount) invalid("Tài liệu không còn tồn tại.", 404);
  return { deleted: true };
}

export async function searchDocuments(role, terms) {
  if (!terms.length) return [];
  // Terms are normalized to ASCII alphanumerics. Restrict audience before any ranking or generation.
  const { rows } = await db.query(
    "SELECT id,title,body FROM qq_documents WHERE (audience='ALL' OR $1='ADMIN') AND search @@ to_tsquery('simple',$2) " +
    "ORDER BY ts_rank(search,to_tsquery('simple',$2)) DESC,updated_at DESC LIMIT 12",
    [role, terms.join(" | ")]);
  return rows;
}

export async function listMemories(userId) {
  return (await db.query("SELECT id,content FROM qq_memories WHERE user_id=$1 ORDER BY id DESC", [userId])).rows;
}

export async function saveMemory(userId, value) {
  const content = field(value, 240, "Ghi nhớ");
  const { rows } = await db.query(
    "INSERT INTO qq_memories(user_id,content) SELECT $1::int,$2::text " +
    "WHERE (SELECT count(*) FROM qq_memories WHERE user_id=$1)<20 " +
    "ON CONFLICT(user_id,content) DO UPDATE SET content=excluded.content RETURNING id,content",
    [userId, content]);
  return rows[0] || invalid("Bộ nhớ đã có 20 mục. Bạn xóa bớt một mục trước nhé.", 409);
}

export async function deleteMemory(userId, id) {
  const result = await db.query("DELETE FROM qq_memories WHERE user_id=$1 AND id=$2", [userId, parseId(id)]);
  if (!result.rowCount) invalid("Không tìm thấy ghi nhớ này.", 404);
  return { deleted: true };
}
