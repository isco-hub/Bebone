import { Entity, PrimaryColumn, Column, CreateDateColumn, Index } from 'typeorm';

@Entity('app_state')
export class AppStateEntity {
  @PrimaryColumn({ type: 'int', default: 1 })
  id: number;

  @Column({ type: 'text' })
  data: string;

  @Column({ type: 'int', default: 0 })
  version: number;

  @Column({ type: 'timestamptz' })
  updated_at: Date;
}

@Entity('users')
export class UserEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column()
  name: string;

  @Column({ unique: true })
  email: string;

  @Column()
  password_hash: string;

  @Column()
  role: string;

  @Column()
  branch: string;

  @Column({ default: 'Active' })
  status: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}

@Entity('sessions')
export class SessionEntity {
  @PrimaryColumn()
  token: string;

  @Index()
  @Column({ type: 'uuid' })
  user_id: string;

  @Column({ type: 'timestamptz' })
  created_at: Date;

  @Column({ type: 'timestamptz' })
  expires_at: Date;

  // refresh token rotation
  @Column({ type: 'varchar', nullable: true })
  refresh_token: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  refresh_expires_at: Date | null;
}
