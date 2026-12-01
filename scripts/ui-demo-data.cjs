// Fictional data for audits, walkthroughs and manual screenshots (T-117). Nothing here is real.
// Seeds one user, one client ("Sample Traders Pvt Ltd") and two engagements into the throw-away profile.
module.exports = async function seedDemo(h) {
  const email = 'demo.partner@example.invalid';
  const password = 'Synthetic-Demo-Password-Not-For-Use';
  const signup = await h.evaluate(`globalThis.electronAPI.sqliteAuth(${JSON.stringify({ action: 'signup', email, password, fullName: 'Demo Partner' })})`);
  const insert = async (table, data) => {
    const r = await h.evaluate(`globalThis.electronAPI.sqliteQuery(${JSON.stringify({ table, action: 'insert', data })})`);
    if (r.error) throw new Error(`${table}: ${r.error.message}`);
    return r.data[0];
  };
  await insert('firm_settings', { firm_name: 'Demo & Associates', place: 'Mumbai' });
  const client = await insert('clients', {
    name: 'Sample Traders Pvt Ltd', constitution: 'private_limited_company', industry: 'Trader', pan: 'AAACS1234F',
    cin: 'U51909MH2015PTC123456', address: '12 Sample Street, Fort', state: 'Maharashtra', pin: '400001',
    contact_person: 'Demo Contact', contact_email: 'accounts@sample.invalid', contact_phone: '9800000000',
  });
  const engagement = (year, name, type = 'tax') => insert('engagements', {
    name, client_id: client.id, client_name: client.name, financial_year: year, engagement_type: type, created_by: signup.data.user_id,
  });
  const engagement2025 = await engagement('2024-25', 'Tax audit FY 2024-25');
  const engagement2026 = await engagement('2026-27', 'Tax audit FY 2026-27');
  // A little activity so the dashboards are not empty. Evidence rows are records only (no file is stored).
  const by = signup.data.user_id;
  for (const [eng, name, type] of [[engagement2025, "Sales ledger FY 2024-25.xlsx", "xlsx"], [engagement2025, "Bank statement March 2025.pdf", "pdf"], [engagement2025, "GST returns summary.pdf", "pdf"]]) {
    await insert("evidence_files", { engagement_id: eng.id, name, file_path: eng.id + "/" + name, file_type: type, mime_type: type === "pdf" ? "application/pdf" : "application/vnd.ms-excel", file_size: 184320, uploaded_by: by });
  }
  await insert("risks", { engagement_id: engagement2025.id, risk_area: "Revenue", description: "Cut-off of sales near year end", risk_type: "significant", inherent_risk: "high", control_risk: "medium", combined_risk: "high", created_by: by });
  await insert("risks", { engagement_id: engagement2025.id, risk_area: "Inventory", description: "Stock held at third-party godown", risk_type: "other", inherent_risk: "medium", control_risk: "low", combined_risk: "medium", created_by: by });
  await insert("review_notes", { engagement_id: engagement2025.id, title: "Confirm cash payments above Rs 10,000", content: "List payments under section 40A(3) for the year.", status: "open", priority: "high", created_by: by });
  await insert("review_notes", { engagement_id: engagement2025.id, title: "Bank confirmation pending", content: "Obtain confirmation for the cash credit account.", status: "responded", priority: "medium", response: "Requested from the bank.", created_by: by });
  return { email, password, userId: signup.data.user_id, client, engagement2025, engagement2026 };
};
