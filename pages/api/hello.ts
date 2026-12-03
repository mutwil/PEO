// Next.js API route support: https://nextjs.org/docs/api-routes/introduction
import type { NextApiRequest, NextApiResponse } from 'next'

type Data = { name: string } | { error: string }

export default function handler(
  req: NextApiRequest,
  res: NextApiResponse<Data>
) {
  if (req.method !== "GET") return res.status(405).end()
  if (Object.keys(req.query).length) return res.status(400).json({ error: "Unexpected request fields" })
  res.status(200).json({ name: 'John Doe' })
}
