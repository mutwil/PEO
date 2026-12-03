import mongoose from "mongoose"

const connectMongo = async () => mongoose.connect(process.env.DB_URL, { autoIndex: false, autoCreate: false })

export default connectMongo
