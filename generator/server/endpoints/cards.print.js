import { readJson, binary, attachment } from '../http.js';
// Saved cards on A4 print sheets: a PDF with the cards at their real size (63.5 x 88.9 mm), full resolution,
// optionally with a gap between them, crop marks and several copies of each. Making it takes a while, so it is a job:
// start it, poll its progress, then download the PDF.
export default [
  { method: 'POST', path: '/api/cards/print', handler: async ({ req, services }) => {
    const { ids, gap, cropMarks, copies } = await readJson(req); // gap in mm, cropMarks on/off, copies of each card
    return services.exports.startPrint(ids, { gap, cropMarks, copies }); // {id, total}
  } },
  { method: 'GET', path: '/api/print-jobs/:id', handler: ({ params, services }) => services.exports.printJob(params.id) },
  { method: 'GET', path: '/api/print-jobs/:id/pdf',
    handler: ({ params, services }) => binary(services.exports.printPdf(params.id), 'application/pdf', attachment('cards-print.pdf')) },
];
