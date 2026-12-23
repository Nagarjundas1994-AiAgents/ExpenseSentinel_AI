using ClaimService as service from '../../srv/claim-service';

// OWNER: Developer 1 - expense claims, approvals, reimbursement
annotate service.ExpenseClaims with {
  claimNo     @title: 'Claim'        @readonly;
  title       @title: 'Title';
  purpose     @title: 'Purpose'      @UI.MultiLineText;
  employee    @title: 'Employee'     @Common.Text: employee.name @Common.TextArrangement: #TextOnly @readonly;
  approver    @title: 'Approver'     @Common.Text: approver.name @Common.TextArrangement: #TextOnly @readonly;
  status      @title: 'Status'       @readonly;
  auditStatus @title: 'Audit'        @readonly;
  submittedOn @title: 'Submitted'    @readonly;
  totalAmount @title: 'Total'        @readonly @Measures.ISOCurrency: currency_code;
};
annotate service.ExpenseItems with {
  itemNo      @title: 'Item'         @readonly;
  category    @title: 'Category'     @Common.Text: category.name @Common.TextArrangement: #TextFirst;
  expenseDate @title: 'Date';
  merchant    @title: 'Merchant';
  amount      @title: 'Amount';
  hasReceipt  @title: 'Receipt';
};
annotate service.ExpenseCategories with @cds.odata.valuelist;

annotate service.ExpenseClaims with @(
  UI.SelectionFields: [ status, auditStatus, submittedOn ],
  UI.LineItem: [
    { Value: claimNo }, { Value: title }, { Value: employee_ID }, { Value: totalAmount },
    { Value: submittedOn }, { Value: status }, { Value: auditStatus },
    { $Type: 'UI.DataFieldForAction', Action: 'ClaimService.approveClaim', Label: 'Approve', Inline: true },
    { $Type: 'UI.DataFieldForAction', Action: 'ClaimService.rejectClaim',  Label: 'Reject',  Inline: true }
  ],
  UI.HeaderInfo: { TypeName: 'Expense Claim', TypeNamePlural: 'Expense Claims', Title: { Value: claimNo }, Description: { Value: title } },
  UI.Identification: [
    { $Type: 'UI.DataFieldForAction', Action: 'ClaimService.approveClaim', Label: 'Approve' },
    { $Type: 'UI.DataFieldForAction', Action: 'ClaimService.rejectClaim',  Label: 'Reject' },
    { $Type: 'UI.DataFieldForAction', Action: 'ClaimService.payClaim',     Label: 'Pay' }
  ],
  UI.FieldGroup #General: { Data: [ { Value: title }, { Value: purpose }, { Value: approver_ID }, { Value: status }, { Value: auditStatus }, { Value: totalAmount } ] },
  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', Label: 'General',          Target: '@UI.FieldGroup#General' },
    { $Type: 'UI.ReferenceFacet', Label: 'Items',            Target: 'items/@UI.LineItem' },
    { $Type: 'UI.ReferenceFacet', Label: 'Approval history', Target: 'approvals/@UI.LineItem' }
  ]
);
annotate service.ExpenseItems with @UI.LineItem: [
  { Value: itemNo }, { Value: category_ID }, { Value: expenseDate }, { Value: merchant }, { Value: amount }, { Value: hasReceipt }
];
annotate service.ClaimApprovals with @UI.LineItem: [
  { Value: decidedAt }, { Value: decision }, { Value: comment }
];
