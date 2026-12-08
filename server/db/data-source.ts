import { DataSource, type DataSourceOptions } from "typeorm"
import type { AppConfig } from "../config.js"
import { entities } from "./entities.js"
import { InitialPlatform1700000000000 } from "./migrations/1700000000000-InitialPlatform.js"
import { ExpandUserRole1700000001000 } from "./migrations/1700000001000-ExpandUserRole.js"
import { ProfileAndPasswordRecovery1700000002000 } from "./migrations/1700000002000-ProfileAndPasswordRecovery.js"
import { PairingTicketFingerprint1700000003000 } from "./migrations/1700000003000-PairingTicketFingerprint.js"
import { MultiInstance1700000004000 } from "./migrations/1700000004000-MultiInstance.js"
import { UniqueInstanceName1700000005000 } from "./migrations/1700000005000-UniqueInstanceName.js"
import { LayoutPublicationSnapshots1700000006000 } from "./migrations/1700000006000-LayoutPublicationSnapshots.js"
import { SessionClientMetadata1700000007000 } from "./migrations/1700000007000-SessionUserAgent.js"

export function createDataSource(config: AppConfig) {
  const common = {
    entities,
    migrations: [
      InitialPlatform1700000000000,
      ExpandUserRole1700000001000,
      ProfileAndPasswordRecovery1700000002000,
      PairingTicketFingerprint1700000003000,
      MultiInstance1700000004000,
      UniqueInstanceName1700000005000,
      LayoutPublicationSnapshots1700000006000,
      SessionClientMetadata1700000007000,
    ],
    synchronize: config.db.synchronize,
    logging: false,
  }

  let options: DataSourceOptions
  if (config.db.driver === "sqlite") {
    options = {
      type: "better-sqlite3",
      database: config.db.sqlitePath,
      ...common,
    }
  } else if (config.db.driver === "postgres") {
    options = { type: "postgres", url: config.db.url, ...common }
  } else {
    options = ({
      type: config.db.driver,
      url: config.db.url,
      charset: "utf8mb4",
      ...common,
    } as DataSourceOptions)
  }
  return new DataSource(options)
}
