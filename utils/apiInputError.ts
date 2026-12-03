import type { NextApiResponse } from "next"
import { InvalidInput } from "./requestValidation"

export function apiInputError(response: NextApiResponse, error: unknown) {
  if (error instanceof InvalidInput) {
    return response.status(400).json({ error: error.message })
  }
  console.error(error)
  return response.status(500).json({ error: "Internal server error" })
}
