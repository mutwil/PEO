import { record, objectId } from "../../../../utils/requestValidation"
import { apiInputError } from "../../../../utils/apiInputError"
import type { NextApiRequest, NextApiResponse } from 'next'

import { getOneGeneById } from '../../../../utils/genes'

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  switch (req.method) {
    case "GET":
      try {
        record(req.query, ["geneId"])
        const geneId = objectId(req.query.geneId, "geneId")
        const result = await getOneGeneById(geneId)
        res.status(200).json(result)
      } catch (error) {
        return apiInputError(res, error)
      }
      break
    default:
      console.log("Method not available for this endpoint")
      res.status(405).json({error: "Method not available for this endpoint"})
  }
}
