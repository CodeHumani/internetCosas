const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME || 'esp32_sensors',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
});

async function setupDatabase() {
    try {
        console.log('Configurando base de datos...');
        
        // Leer y ejecutar el script de inicialización
        const fs = require('fs');
        const path = require('path');
        const sqlScript = fs.readFileSync(path.join(__dirname, '../database/init-db.sql'), 'utf8');
        
        await pool.query(sqlScript);
        console.log('✅ Base de datos configurada correctamente');
        
        // Verificar tablas creadas
        const result = await pool.query(`
            SELECT table_name 
            FROM information_schema.tables 
            WHERE table_schema = 'public'
        `);
        
        console.log('📊 Tablas creadas:');
        result.rows.forEach(row => {
            console.log(`   - ${row.table_name}`);
        });
        
    } catch (error) {
        console.error('❌ Error configurando base de datos:', error.message);
        process.exit(1);
    } finally {
        await pool.end();
    }
}

setupDatabase();