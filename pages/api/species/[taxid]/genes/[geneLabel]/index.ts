import { record, taxid as readTaxid, text } from "../../../../../../utils/requestValidation"
import { apiInputError } from "../../../../../../utils/apiInputError"
import type { NextApiRequest, NextApiResponse } from 'next'

import { getSampleAnnotations } from '../../../../../../utils/sampleAnnotations'

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET") {
    return res.status(405).json({error: "Method not available for this endpoint"})
  }
  try {
    record(req.query, ["taxid", "geneLabel"])
    const taxid = readTaxid(req.query.taxid)
    const geneLabel = text(req.query.geneLabel, "geneLabel")
    const sas = await getSampleAnnotations(taxid, geneLabel)
    res.status(200).json(sas)
  } catch (error) {
    return apiInputError(res, error)
  }
}
