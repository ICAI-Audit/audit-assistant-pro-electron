// CARO 2020, paragraph 3: every row in the Order's own words (S.O. 849(E), 25 February 2020, as reprinted in the ICAI
// Guidance Note on CARO 2020, Revised 2022, Appendix I). Cut by program from the source text; do not reword.
// Paragraphs 1, 2 and 4 are not part of the report (owner, 3 December 2026).

export interface CaroRow {
  /** The key its answer is stored under, e.g. 3(i)(a)(A). */
  id: string;
  /** The clause of paragraph 3 it belongs to, e.g. (i). */
  clause: string;
  text: string;
  /** The format the Order itself gives for this row. */
  table?: { columns: string[]; note: string };
}

export const CARO_ROWS: CaroRow[] = [
  {
    "id": "3(i)(a)(A)",
    "clause": "(i)",
    "text": "(i) (a) (A) whether the company is maintaining proper records showing full particulars, including quantitative details and situation of Property, Plant and Equipment;"
  },
  {
    "id": "3(i)(a)(B)",
    "clause": "(i)",
    "text": "(B) whether the company is maintaining proper records showing full particulars of intangible assets;"
  },
  {
    "id": "3(i)(b)",
    "clause": "(i)",
    "text": "(b) whether these Property, Plant and Equipment have been physically verified by the management at reasonable intervals; whether any material discrepancies were noticed on such verification and if so, whether the same have been properly dealt with in the books of account;"
  },
  {
    "id": "3(i)(c)",
    "clause": "(i)",
    "text": "(c) whether the title deeds of all the immovable properties (other than properties where the company is the lessee and the lease agreements are duly executed in favour of the lessee) disclosed in the financial statements are held in the name of the company, if not, provide the details thereof in the format below:-",
    "table": {
      "columns": [
        "Description of property",
        "Gross carrying value",
        "Held in name of",
        "Whether promoter, director or their relative or employee",
        "Period held – indicate range, where appropriate",
        "Reason for not being held in name of company*"
      ],
      "note": "*also indicate if in dispute"
    }
  },
  {
    "id": "3(i)(d)",
    "clause": "(i)",
    "text": "(d) whether the company has revalued its Property, Plant and Equipment (including Right of Use assets) or intangible assets or both during the year and, if so, whether the revaluation is based on the valuation by a Registered Valuer; specify the amount of change, if change is 10% or more in the aggregate of the net carrying value of each class of Property, Plant and Equipment or intangible assets;"
  },
  {
    "id": "3(i)(e)",
    "clause": "(i)",
    "text": "(e) whether any proceedings have been initiated or are pending against the company for holding any benami property under the Benami Transactions (Prohibition) Act, 1988 (45 of 1988) and rules made thereunder, if so, whether the company has appropriately disclosed the details in its financial statements;"
  },
  {
    "id": "3(ii)(a)",
    "clause": "(ii)",
    "text": "(ii) (a) whether physical verification of inventory has been conducted at reasonable intervals by the management and whether, in the opinion of the auditor, the coverage and procedure of such verification by the management is appropriate; whether any discrepancies of 10% or more in the aggregate for each class of inventory were noticed and if so, whether they have been properly dealt with in the books of account;"
  },
  {
    "id": "3(ii)(b)",
    "clause": "(ii)",
    "text": "(b) whether during any point of time of the year, the company has been sanctioned working capital limits in excess of five crore rupees, in aggregate, from banks or financial institutions on the basis of security of current assets; whether the quarterly returns or statements filed by the company with such banks or financial institutions are in agreement with the books of account of the Company, if not, give details;"
  },
  {
    "id": "3(iii)",
    "clause": "(iii)",
    "text": "(iii) whether during the year the company has made investments in, provided any guarantee or security or granted any loans or advances in the nature of loans, secured or unsecured, to companies, firms, Limited Liability Partnerships or any other parties, if so,-"
  },
  {
    "id": "3(iii)(a)",
    "clause": "(iii)",
    "text": "(a) whether during the year the company has provided loans or provided advances in the nature of loans, or stood guarantee, or provided security to any other entity [not applicable to companies whose principal business is to give loans], if so, indicate-"
  },
  {
    "id": "3(iii)(a)(A)",
    "clause": "(iii)",
    "text": "(A) the aggregate amount during the year, and balance outstanding at the balance sheet date with respect to such loans or advances and guarantees or security to subsidiaries, joint ventures and associates;"
  },
  {
    "id": "3(iii)(a)(B)",
    "clause": "(iii)",
    "text": "(B) the aggregate amount during the year, and balance outstanding at the balance sheet date with respect to such loans or advances and guarantees or security to parties other than subsidiaries, joint ventures and associates;"
  },
  {
    "id": "3(iii)(b)",
    "clause": "(iii)",
    "text": "(b) whether the investments made, guarantees provided, security given and the terms and conditions of the grant of all loans and advances in the nature of loans and guarantees provided are not prejudicial to the company’s interest;"
  },
  {
    "id": "3(iii)(c)",
    "clause": "(iii)",
    "text": "(c) in respect of loans and advances in the nature of loans, whether the schedule of repayment of principal and payment of interest has been stipulated and whether the repayments or receipts are regular;"
  },
  {
    "id": "3(iii)(d)",
    "clause": "(iii)",
    "text": "(d) if the amount is overdue, state the total amount overdue for more than ninety days, and whether reasonable steps have been taken by the company for recovery of the principal and interest;"
  },
  {
    "id": "3(iii)(e)",
    "clause": "(iii)",
    "text": "(e) whether any loan or advance in the nature of loan granted which has fallen due during the year, has been renewed or extended or fresh loans granted to settle the overdues of existing loans given to the same parties, if so, specify the aggregate amount of such dues renewed or extended or settled by fresh loans and the percentage of the aggregate to the total loans or advances in the nature of loans granted during the year [not applicable to companies whose principal business is to give loans];"
  },
  {
    "id": "3(iii)(f)",
    "clause": "(iii)",
    "text": "(f) whether the company has granted any loans or advances in the nature of loans either repayable on demand or without specifying any terms or period of repayment, if so, specify the aggregate amount, percentage thereof to the total loans granted, aggregate amount of loans granted to Promoters, related parties as defined in clause (76) of section 2 of the Companies Act, 2013;"
  },
  {
    "id": "3(iv)",
    "clause": "(iv)",
    "text": "(iv) in respect of loans, investments, guarantees, and security, whether provisions of sections 185 and 186 of the Companies Act have been complied with, if not, provide the details thereof;"
  },
  {
    "id": "3(v)",
    "clause": "(v)",
    "text": "(v) in respect of deposits accepted by the company or amounts which are deemed to be deposits, whether the directives issued by the Reserve Bank of India and the provisions of sections 73 to 76 or any other relevant provisions of the Companies Act and the rules made thereunder, where applicable, have been complied with, if not, the nature of such contraventions be stated; if an order has been passed by Company Law Board or National Company Law Tribunal or Reserve Bank of India or any court or any other tribunal, whether the same has been complied with or not;"
  },
  {
    "id": "3(vi)",
    "clause": "(vi)",
    "text": "(vi) whether maintenance of cost records has been specified by the Central Government under sub-section (1) of section 148 of the Companies Act and whether such accounts and records have been so made and maintained;"
  },
  {
    "id": "3(vii)(a)",
    "clause": "(vii)",
    "text": "(vii) (a) whether the company is regular in depositing undisputed statutory dues including Goods and Services Tax, provident fund, employees' state insurance, income-tax, sales-tax, service tax, duty of customs, duty of excise, value added tax, cess and any other statutory dues to the appropriate authorities and if not, the extent of the arrears of outstanding statutory dues as on the last day of the financial year concerned for a period of more than six months from the date they became payable, shall be indicated;"
  },
  {
    "id": "3(vii)(b)",
    "clause": "(vii)",
    "text": "(b) where statutory dues referred to in sub-clause (a) have not been deposited on account of any dispute, then the amounts involved and the forum where dispute is pending shall be mentioned (a mere representation to the concerned Department shall not be treated as a dispute);"
  },
  {
    "id": "3(viii)",
    "clause": "(viii)",
    "text": "(viii) whether any transactions not recorded in the books of account have been surrendered or disclosed as income during the year in the tax assessments under the Income Tax Act, 1961 (43 of 1961), if so, whether the previously unrecorded income has been properly recorded in the books of account during the year;"
  },
  {
    "id": "3(ix)(a)",
    "clause": "(ix)",
    "text": "(ix) (a) whether the company has defaulted in repayment of loans or other borrowings or in the payment of interest thereon to any lender, if yes, the period and the amount of default to be reported as per the format below:-",
    "table": {
      "columns": [
        "Nature of borrowing, including debt securities",
        "Name of lender*",
        "Amount not paid on due date",
        "Whether principal or interest",
        "No. of days delay or unpaid",
        "Remarks, if any"
      ],
      "note": "*lender wise details to be provided in case of defaults to banks, financial institutions and Government."
    }
  },
  {
    "id": "3(ix)(b)",
    "clause": "(ix)",
    "text": "(b) whether the company is a declared wilful defaulter by any bank or financial institution or other lender;"
  },
  {
    "id": "3(ix)(c)",
    "clause": "(ix)",
    "text": "(c) whether term loans were applied for the purpose for which the loans were obtained; if not, the amount of loan so diverted and the purpose for which it is used may be reported;"
  },
  {
    "id": "3(ix)(d)",
    "clause": "(ix)",
    "text": "(d) whether funds raised on short term basis have been utilised for long term purposes, if yes, the nature and amount to be indicated;"
  },
  {
    "id": "3(ix)(e)",
    "clause": "(ix)",
    "text": "(e) whether the company has taken any funds from any entity or person on account of or to meet the obligations of its subsidiaries, associates or joint ventures, if so, details thereof with nature of such transactions and the amount in each case;"
  },
  {
    "id": "3(ix)(f)",
    "clause": "(ix)",
    "text": "(f) whether the company has raised loans during the year on the pledge of securities held in its subsidiaries, joint ventures or associate companies, if so, give details thereof and also report if the company has defaulted in repayment of such loans raised;"
  },
  {
    "id": "3(x)(a)",
    "clause": "(x)",
    "text": "(x) (a) whether moneys raised by way of initial public offer or further public offer (including debt instruments) during the year were applied for the purposes for which those are raised, if not, the details together with delays or default and subsequent rectification, if any, as may be applicable, be reported;"
  },
  {
    "id": "3(x)(b)",
    "clause": "(x)",
    "text": "(b) whether the company has made any preferential allotment or private placement of shares or convertible debentures (fully, partially or optionally convertible) during the year and if so, whether the requirements of section 42 and section 62 of the Companies Act, 2013 have been complied with and the funds raised have been used for the purposes for which the funds were raised, if not, provide details in respect of amount involved and nature of non-compliance;"
  },
  {
    "id": "3(xi)(a)",
    "clause": "(xi)",
    "text": "(xi) (a) whether any fraud by the company or any fraud on the company has been noticed or reported during the year, if yes, the nature and the amount involved is to be indicated;"
  },
  {
    "id": "3(xi)(b)",
    "clause": "(xi)",
    "text": "(b) whether any report under sub-section (12) of section 143 of the Companies Act has been filed by the auditors in Form ADT-4 as prescribed under rule 13 of Companies (Audit and Auditors) Rules, 2014 with the Central Government;"
  },
  {
    "id": "3(xi)(c)",
    "clause": "(xi)",
    "text": "(c) whether the auditor has considered whistle-blower complaints, if any, received during the year by the company;"
  },
  {
    "id": "3(xii)(a)",
    "clause": "(xii)",
    "text": "(xii) (a) whether the Nidhi Company has complied with the Net Owned Funds to Deposits in the ratio of 1:20 to meet out the liability;"
  },
  {
    "id": "3(xii)(b)",
    "clause": "(xii)",
    "text": "(b) whether the Nidhi Company is maintaining ten per cent. unencumbered term deposits as specified in the Nidhi Rules, 2014 to meet out the liability;"
  },
  {
    "id": "3(xii)(c)",
    "clause": "(xii)",
    "text": "(c) whether there has been any default in payment of interest on deposits or repayment thereof for any period and if so, the details thereof;"
  },
  {
    "id": "3(xiii)",
    "clause": "(xiii)",
    "text": "(xiii) whether all transactions with the related parties are in compliance with sections 177 and 188 of Companies Act where applicable and the details have been disclosed in the financial statements, etc., as required by the applicable accounting standards;"
  },
  {
    "id": "3(xiv)(a)",
    "clause": "(xiv)",
    "text": "(xiv) (a) whether the company has an internal audit system commensurate with the size and nature of its business;"
  },
  {
    "id": "3(xiv)(b)",
    "clause": "(xiv)",
    "text": "(b) whether the reports of the Internal Auditors for the period under audit were considered by the statutory auditor;"
  },
  {
    "id": "3(xv)",
    "clause": "(xv)",
    "text": "(xv) whether the company has entered into any non-cash transactions with directors or persons connected with him and if so, whether the provisions of section 192 of Companies Act have been complied with;"
  },
  {
    "id": "3(xvi)(a)",
    "clause": "(xvi)",
    "text": "(xvi) (a) whether the company is required to be registered under section 45-IA of the Reserve Bank of India Act, 1934 (2 of 1934) and if so, whether the registration has been obtained;"
  },
  {
    "id": "3(xvi)(b)",
    "clause": "(xvi)",
    "text": "(b) whether the company has conducted any Non-Banking Financial or Housing Finance activities without a valid Certificate of Registration (CoR) from the Reserve Bank of India as per the Reserve Bank of India Act, 1934;"
  },
  {
    "id": "3(xvi)(c)",
    "clause": "(xvi)",
    "text": "(c) whether the company is a Core Investment Company (CIC) as defined in the regulations made by the Reserve Bank of India, if so, whether it continues to fulfil the criteria of a CIC, and in case the company is an exempted or unregistered CIC, whether it continues to fulfil such criteria;"
  },
  {
    "id": "3(xvi)(d)",
    "clause": "(xvi)",
    "text": "(d) whether the Group has more than one CIC as part of the Group, if yes, indicate the number of CICs which are part of the Group;"
  },
  {
    "id": "3(xvii)",
    "clause": "(xvii)",
    "text": "(xvii) whether the company has incurred cash losses in the financial year and in the immediately preceding financial year, if so, state the amount of cash losses;"
  },
  {
    "id": "3(xviii)",
    "clause": "(xviii)",
    "text": "(xviii) whether there has been any resignation of the statutory auditors during the year, if so, whether the auditor has taken into consideration the issues, objections or concerns raised by the outgoing auditors;"
  },
  {
    "id": "3(xix)",
    "clause": "(xix)",
    "text": "(xix) on the basis of the financial ratios, ageing and expected dates of realisation of financial assets and payment of financial liabilities, other information accompanying the financial statements, the auditor’s knowledge of the Board of Directors and management plans, whether the auditor is of the opinion that no material uncertainty exists as on the date of the audit report that company is capable of meeting its liabilities existing at the date of balance sheet as and when they fall due within a period of one year from the balance sheet date;"
  },
  {
    "id": "3(xx)(a)",
    "clause": "(xx)",
    "text": "(xx) (a) whether, in respect of other than ongoing projects, the company has transferred unspent amount to a Fund specified in Schedule VII to the Companies Act within a period of six months of the expiry of the financial year in compliance with second proviso to sub-section (5) of section 135 of the said Act;"
  },
  {
    "id": "3(xx)(b)",
    "clause": "(xx)",
    "text": "(b) whether any amount remaining unspent under sub-section (5) of section 135 of the Companies Act, pursuant to any ongoing project, has been transferred to special account in compliance with the provision of sub-section (6) of section 135 of the said Act;"
  },
  {
    "id": "3(xxi)",
    "clause": "(xxi)",
    "text": "(xxi) whether there have been any qualifications or adverse remarks by the respective auditors in the Companies (Auditor's Report) Order (CARO) reports of the companies included in the consolidated financial statements, if yes, indicate the details of the companies and the paragraph numbers of the CARO report containing the qualifications or adverse remarks."
  }
];

/** (i) to (xxi), in the Order's sequence. */
export const CARO_CLAUSES: string[] = [...new Set(CARO_ROWS.map((row) => row.clause))];
