import { record, pagination, text } from "../../../utils/requestValidation"
import { apiInputError } from "../../../utils/apiInputError"
import type { NextApiRequest, NextApiResponse } from 'next'

import { getGeneLabelsSearchPage } from '../../../utils/genes'

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  switch (req.method) {
    case "GET":
      try {
        record(req.query, ["searchTerm", "pageIndex", "pageSize"])
        const searchTerm = text(req.query.searchTerm, "searchTerm", 200, true)
        const {pageIndex: parsedPageIndex, pageSize: parsedPageSize} = pagination(req.query)

        const results = await getGeneLabelsSearchPage(searchTerm, parsedPageIndex, parsedPageSize)
        res.status(200).json(results)
      } catch (error) {
        return apiInputError(res, error)
      }
      break
    default:
      console.log("Method not available for this endpoint")
      res.status(405).json({error: "Method not available for this endpoint"})
  }
}
